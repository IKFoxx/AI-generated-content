/**
 * Headless economy simulator: plays the real Simulation with scripted player profiles and reports
 * milestone timings against the balancing targets. Usage:
 *   npm run sim              → 5 min, 30 min, 2 h, 8 h horizons
 *   npm run sim -- --long    → also 24 h and 7 days (slow-ish; idle profile only for 7 d)
 */
import { Simulation } from '../src/game/core/simulation';
import { createInitialState, reputationStars } from '../src/game/core/state';
import { formatDuration, formatNumber } from '../src/game/core/numbers';
import { CLICK_UPGRADES, RESTAURANT_UPGRADES } from '../src/game/data/upgrades';
import { RECIPES } from '../src/game/data/recipes';
import { EMPLOYEE_TEMPLATES } from '../src/game/data/employees';
import { upgradeCost } from '../src/game/systems/economy';
import { prestigePointsFor } from '../src/game/systems/progression';

interface Profile {
  name: string;
  clicksPerSecond: number;
  /** how often the player checks the shop */
  shopEveryMs: number;
  /** while "away", the profile neither clicks nor shops (idle player) */
  activeFractionOfHour: number;
  preferClick: number;
}

const PROFILES: Profile[] = [
  { name: 'active clicker', clicksPerSecond: 6, shopEveryMs: 10_000, activeFractionOfHour: 1, preferClick: 2 },
  { name: 'idle', clicksPerSecond: 0.3, shopEveryMs: 300_000, activeFractionOfHour: 0.15, preferClick: 0.5 },
  { name: 'balanced', clicksPerSecond: 3, shopEveryMs: 20_000, activeFractionOfHour: 0.6, preferClick: 1 },
  { name: 'optimizer', clicksPerSecond: 7, shopEveryMs: 5_000, activeFractionOfHour: 1, preferClick: 1 },
];

interface Action {
  label: string;
  cost: number;
  value: number;
  run: () => boolean;
}

function actions(sim: Simulation, p: Profile): Action[] {
  const s = sim.state;
  const out: Action[] = [];
  for (const u of CLICK_UPGRADES) {
    const lv = s.upgrades.click[u.id] ?? 0;
    if (lv >= u.maxLevel || !u.unlock(s).ok) continue;
    out.push({ label: `click:${u.id}`, cost: upgradeCost(u, lv), value: p.preferClick, run: () => sim.buyClickUpgrade(u.id).ok });
  }
  for (const u of RESTAURANT_UPGRADES) {
    const lv = s.upgrades.restaurant[u.id] ?? 0;
    if (lv >= u.maxLevel || !u.unlock(s).ok) continue;
    const weight = u.id === 'extra-table' || u.id === 'oven' ? 3 : 1.2;
    out.push({ label: `rest:${u.id}`, cost: upgradeCost(u, lv), value: weight, run: () => sim.buyRestaurantUpgrade(u.id).ok });
  }
  for (const r of RECIPES) {
    if (s.recipes.unlocked.includes(r.id) || s.restaurant.level < r.unlockLevel) continue;
    out.push({ label: `recipe:${r.id}`, cost: r.unlockCost, value: 3, run: () => sim.unlockRecipe(r.id).ok });
  }
  for (const t of EMPLOYEE_TEMPLATES) {
    if (t.role === 'owner' || !t.unlock(s).ok) continue;
    const count = s.restaurant.employees.filter((e) => e.templateId === t.id).length;
    if (count >= t.maxCount) continue;
    out.push({ label: `hire:${t.id}`, cost: sim.hireCost(t.id), value: 4, run: () => sim.hire(t.id).ok });
  }
  return out;
}

function shop(sim: Simulation, p: Profile, log: (label: string) => void): void {
  for (let guard = 0; guard < 50; guard++) {
    const affordable = actions(sim, p).filter((a) => a.cost <= sim.state.currencies.coins);
    if (!affordable.length) return;
    affordable.sort((a, b) => b.value / Math.log10(b.cost + 10) - a.value / Math.log10(a.cost + 10));
    const a = affordable[0];
    if (a.run()) log(a.label);
    else return;
  }
}

interface Milestones {
  [k: string]: number | undefined;
}

function play(p: Profile, horizonMs: number, seed = 42) {
  const t0 = 1_700_000_000_000;
  const sim = new Simulation(createInitialState(t0, seed));
  const m: Milestones = {};
  const mark = (k: string, t: number) => (m[k] ??= t);
  let nextShop = 0;
  let clickDebt = 0;
  const step = 100;
  for (let t = 0; t < horizonMs; t += step) {
    const minuteOfHour = (t / 60_000) % 60;
    const active = minuteOfHour < 60 * p.activeFractionOfHour;
    if (active) {
      clickDebt += (p.clicksPerSecond * step) / 1000;
      while (clickDebt >= 1) {
        sim.click(t0 + t + Math.random() * step);
        clickDebt--;
      }
      if (t >= nextShop) {
        nextShop = t + p.shopEveryMs;
        shop(sim, p, (label) => {
          mark('first upgrade', t);
          if (label.startsWith('hire:')) mark('first employee', t);
          if (label === 'hire:kees') mark('automation (chef + waiter)', t);
          if (label === 'rest:extra-table' && (sim.state.upgrades.restaurant['extra-table'] ?? 0) >= 2) mark('café expansion (3 tables)', t);
          if (label.startsWith('hire:henk')) mark('advanced automation (manager)', t);
        });
      }
    }
    sim.tick(step);
    if (sim.state.recipes.unlocked.length >= 3) mark('multiple recipes (3)', t);
    if (prestigePointsFor(sim.state.prestige.runCoins) > 0) mark('prestige available', t);
  }
  return { sim, m };
}

const TARGETS: Record<string, number> = {
  'first upgrade': 60_000,
  'first employee': 5 * 60_000,
  'automation (chef + waiter)': 10 * 60_000,
  'café expansion (3 tables)': 20 * 60_000,
  'multiple recipes (3)': 45 * 60_000,
  'advanced automation (manager)': 3 * 3_600_000,
  'prestige available': 10 * 3_600_000,
};

const long = process.argv.includes('--long');
const horizons = [5 * 60_000, 30 * 60_000, 2 * 3_600_000, 8 * 3_600_000, ...(long ? [24 * 3_600_000] : [])];

for (const p of PROFILES) {
  console.log(`\n=== ${p.name} ===`);
  for (const h of horizons) {
    const started = Date.now();
    const { sim, m } = play(p, h);
    const s = sim.state;
    console.log(
      `${formatDuration(h).padEnd(8)} coins ${formatNumber(s.currencies.coins).padStart(8)} | lifetime ${formatNumber(s.stats.lifetimeCoins).padStart(8)} | ` +
        `lvl ${s.restaurant.level} | ★${reputationStars(s)} | orders ${s.stats.ordersPaid} | lost ${s.stats.customersLost} | ` +
        `staff ${s.restaurant.employees.length - 1} | net/s ${formatNumber(s.stats.restaurantNetPerSecEma)} | ` +
        `click share ${((s.stats.clickCoins / Math.max(1, s.stats.lifetimeCoins)) * 100).toFixed(0)}%  (${Date.now() - started} ms)`,
    );
    if (h === horizons[horizons.length - 1]) {
      for (const [k, target] of Object.entries(TARGETS)) {
        const got = m[k];
        const verdict = got == null ? 'NOT REACHED' : got <= target * 1.5 && got >= target * 0.33 ? 'ok' : got < target ? 'early' : 'late';
        console.log(`   ${k.padEnd(32)} target ${formatDuration(target).padEnd(8)} actual ${got == null ? '—' : formatDuration(got)}  ${verdict}`);
      }
    }
  }
}

if (long) {
  const { sim } = play(PROFILES[1], 7 * 24 * 3_600_000);
  console.log(`\nidle 7 days: lifetime ${formatNumber(sim.state.stats.lifetimeCoins)}, level ${sim.state.restaurant.level}, prestige points available ${prestigePointsFor(sim.state.prestige.runCoins)}`);
}
