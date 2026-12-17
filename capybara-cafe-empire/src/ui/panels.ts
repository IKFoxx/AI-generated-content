import { BALANCE } from '../game/config/balance';
import { formatDuration, formatNumber } from '../game/core/numbers';
import type { Simulation } from '../game/core/simulation';
import { reputationStars, type Employee, type GameState, type View } from '../game/core/state';
import { ACHIEVEMENTS, LOCATIONS } from '../game/data/content';
import { EMPLOYEE_TEMPLATES, PERSONALITY_INFO } from '../game/data/employees';
import { RECIPES } from '../game/data/recipes';
import { CLICK_UPGRADES, RESTAURANT_UPGRADES, type UpgradeDef } from '../game/data/upgrades';
import { autoClickIncomePerSec, coinsPerClick, upgradeCost } from '../game/systems/economy';
import { prestigePreview } from '../game/systems/progression';
import { dishPrice, employeeWorkRate, seatCount, spawnIntervalMs, wagesPerMinute } from '../game/systems/restaurant';
import { h, setAttr, setText } from './dom';

export type Tab = 'upgrades' | 'shop' | 'staff' | 'recipes' | 'map' | 'collection' | 'prestige' | 'settings';

export interface AppApi {
  toast(msg: string, kind?: 'gold' | 'plain', action?: { label: string; run: () => void }): void;
  confirm(opts: { title: string; body: HTMLElement | string; confirmLabel: string; danger?: boolean; onConfirm: () => void }): void;
  setView(v: View): void;
  openTab(t: Tab): void;
  saveNow(): void;
  exportSave(): void;
  importSave(): void;
  resetSave(): void;
  replayTutorial(): void;
  applySettings(): void;
  wide(): boolean;
}

export interface Panel {
  title: string;
  el: HTMLElement;
  update(): void;
  /** when the key changes, the panel is rebuilt (structure changed); otherwise only update() runs */
  key(): string;
}

export const RECIPE_EMOJI: Record<string, string> = {
  lemonade: '🍋',
  coffee: '☕',
  'berry-muffin': '🧁',
  pancakes: '🥞',
  'tomato-soup': '🍅',
  'matcha-latte': '🍵',
  waffles: '🧇',
  'carrot-cake': '🥕',
};

/* ------------------------------------------------------------------ menu item (upgrade card as a café menu line) */

interface MenuItem {
  li: HTMLLIElement;
  update(s: {
    level?: number;
    price: string;
    affordable: boolean;
    locked: string | null;
    maxed: boolean;
    next?: string;
    priceLabel?: string;
    shortfall?: string;
  }): void;
}

function menuItem(icon: string, name: string, desc: string, onBuy: () => void): MenuItem {
  const lvl = h('span', { class: 'lvl' });
  const price = h('span', { class: 'price' });
  const next = h('span', { class: 'next' });
  const why = h('span', { class: 'why' });
  const btn = h(
    'button',
    { class: 'item', onClick: onBuy },
    h('span', { class: 'ico', 'aria-hidden': 'true' }, icon),
    h('span', { class: 'line' }, h('span', { class: 'name' }, name), lvl, h('span', { class: 'leader', 'aria-hidden': 'true' }), price),
    h('span', { class: 'desc' }, desc),
    next,
    why,
  );
  const li = h('li', {}, btn);
  return {
    li,
    update(s) {
      setText(lvl, s.level != null && s.level > 0 ? `Lv ${s.level}` : '');
      setText(price, s.maxed ? 'Maxed' : s.locked ? 'Locked' : s.price);
      setText(next, s.next ?? '');
      setText(why, s.locked ?? (!s.maxed && !s.affordable && s.shortfall ? `Need ${s.shortfall} more coins` : ''));
      btn.classList.toggle('locked', !!s.locked);
      btn.classList.toggle('maxed', s.maxed);
      btn.classList.toggle('cant', !s.locked && !s.maxed && !s.affordable);
      btn.disabled = !!s.locked || s.maxed;
      setAttr(btn, 'aria-disabled', !s.affordable ? 'true' : null);
      setAttr(btn, 'aria-label', `${name}. ${desc} ${s.maxed ? 'Maxed.' : s.locked ? `Locked: ${s.locked}` : `${s.priceLabel ?? 'Costs'} ${s.price} coins.`}`);
    },
  };
}

function upgradeMenu(sim: Simulation, defs: UpgradeDef[], levels: () => Record<string, number>, buy: (id: string) => { ok: boolean; reason?: string }, app: AppApi) {
  const items = defs.map((d) => ({
    d,
    item: menuItem(d.icon, d.name, d.description, () => {
      const r = buy(d.id);
      if (!r.ok) app.toast(r.reason ?? 'Not possible');
    }),
  }));
  const ul = h('ul', { class: 'menu' }, ...items.map((i) => i.item.li));
  const update = () => {
    const s = sim.state;
    for (const { d, item } of items) {
      const lv = levels()[d.id] ?? 0;
      const cost = upgradeCost(d, lv);
      const unlock = d.unlock(s);
      item.update({
        level: lv,
        price: formatNumber(cost),
        affordable: s.currencies.coins >= cost,
        shortfall: formatNumber(cost - s.currencies.coins),
        locked: unlock.ok ? null : unlock.reason,
        maxed: lv >= d.maxLevel,
        next: lv >= d.maxLevel ? `Now: ${d.effect(lv)}` : `Next: ${d.effect(lv + 1)}`,
      });
    }
  };
  return { ul, update };
}

/* ------------------------------------------------------------------ panels */

export function upgradesPanel(sim: Simulation, app: AppApi): Panel {
  const lede = h('p', { class: 'lede' });
  const menu = upgradeMenu(sim, CLICK_UPGRADES, () => sim.state.upgrades.click, (id) => sim.buyClickUpgrade(id), app);
  const facts = h('dl', { class: 'facts' });
  const el = h(
    'div',
    {},
    lede,
    menu.ul,
    h('h3', {}, 'Your café right now'),
    facts,
    h('button', { class: 'btn secondary', onClick: () => app.setView('restaurant') }, 'Go to the restaurant'),
  );
  const update = () => {
    const s = sim.state;
    const per = coinsPerClick(s);
    const auto = autoClickIncomePerSec(s);
    setText(lede, `Each boop earns ${formatNumber(per)} coin${per === 1 ? '' : 's'}.${auto > 0 ? ` Auto-boops add ${formatNumber(auto)} per second.` : ''}`);
    menu.update();
    const r = s.restaurant;
    const rows: Array<[string, string]> = [
      ['Guests inside', `${r.customers.length}`],
      ['Seats taken', `${Object.keys(r.seatReservations).length} of ${seatCount(sim)}`],
      ['Orders in the kitchen', `${r.orders.filter((o) => o.state === 'queued' || o.state === 'cooking').length}`],
      ['Net income', `${formatNumber(s.stats.restaurantNetPerSecEma * 60)} per min`],
    ];
    facts.replaceChildren(...rows.flatMap(([a, b]) => [h('dt', {}, a), h('dd', {}, b)]));
  };
  return { title: 'Capybara menu', el, update, key: () => 'upgrades' };
}

export function shopPanel(sim: Simulation, app: AppApi): Panel {
  const lede = h('p', { class: 'lede' });
  const menu = upgradeMenu(sim, RESTAURANT_UPGRADES, () => sim.state.upgrades.restaurant, (id) => sim.buyRestaurantUpgrade(id), app);
  const el = h('div', {}, lede, menu.ul);
  return {
    title: 'Café shop',
    el,
    key: () => 'shop',
    update: () => {
      setText(lede, `New guests arrive about every ${(spawnIntervalMs(sim.state) / 1000).toFixed(1)} s. Furniture is placed in fixed spots for now.`);
      menu.update();
    },
  };
}

function activityText(e: Employee): string {
  switch (e.activity) {
    case 'cooking':
      return 'cooking';
    case 'carrying':
      return 'serving a dish';
    case 'walking':
      return e.task ? 'on the way' : 'walking';
    case 'napping':
      return 'napping';
    case 'managing':
      return 'supervising';
    default:
      return 'waiting for orders';
  }
}

export function staffPanel(sim: Simulation, app: AppApi): Panel {
  const hireItems = EMPLOYEE_TEMPLATES.filter((t) => t.role !== 'owner').map((t) => ({
    t,
    item: menuItem(t.role === 'chef' ? '🧑‍🍳' : t.role === 'waiter' ? '🛎️' : t.role === 'barista' ? '☕' : '📋', t.repeatable ? t.name : `${t.name}, ${t.role}`, `${t.blurb} Wage ${t.wagePerMinute}/min.`, () => {
      const r = sim.hire(t.id);
      if (!r.ok) app.toast(r.reason ?? 'Cannot hire');
    }),
  }));
  const team = h('div', {});
  const lede = h('p', { class: 'lede' });
  const el = h('div', {}, lede, h('h3', {}, 'Your team'), team, h('h3', {}, 'Hire'), h('ul', { class: 'menu' }, ...hireItems.map((x) => x.item.li)));
  const rows = new Map<number, { row: HTMLElement; meta: HTMLElement; xp: HTMLElement; train: HTMLButtonElement }>();

  const buildTeam = () => {
    rows.clear();
    team.replaceChildren(
      ...sim.state.restaurant.employees.map((e) => {
        const meta = h('span', { class: 'meta' });
        const xp = h('i');
        const train = h('button', { class: 'btn secondary', onClick: () => { const r = sim.train(e.id); if (!r.ok) app.toast(r.reason ?? 'Cannot train'); } }, 'Train');
        const actions = h('div', { class: 'actions' }, train);
        if (e.role !== 'owner') {
          actions.append(
            h('button', {
              class: 'btn quiet',
              onClick: () =>
                app.confirm({
                  title: `Let ${e.name} go?`,
                  body: `${e.name} leaves the café right away. Any dish they were working on goes back to the kitchen queue. Their hire cost is not refunded.`,
                  confirmLabel: `Dismiss ${e.name}`,
                  danger: true,
                  onConfirm: () => sim.dismiss(e.id),
                }),
            }, 'Dismiss'),
          );
        }
        const row = h('div', { class: 'person' }, h('span', { class: 'name' }, e.role === 'owner' ? 'You, the owner' : `${e.name}, ${e.role}`), actions, meta, h('div', { class: 'xp', 'aria-hidden': 'true' }, xp));
        rows.set(e.id, { row, meta, xp, train });
        return row;
      }),
    );
  };

  return {
    title: 'Staff',
    el,
    key: () => 'staff:' + sim.state.restaurant.employees.map((e) => e.id).join(','),
    update: () => {
      if (rows.size !== sim.state.restaurant.employees.length) buildTeam();
      const s = sim.state;
      setText(lede, `Wages: ${formatNumber(wagesPerMinute(s))} coins per minute, paid from your coins. Staff work in every view and while you are away.`);
      for (const e of s.restaurant.employees) {
        const r = rows.get(e.id);
        if (!r) continue;
        const need = BALANCE.staff.xpForLevel(e.level);
        setText(r.meta, `Lv ${e.level}, ${PERSONALITY_INFO[e.personality].replace(/\.$/, '').toLowerCase()}, speed ×${employeeWorkRate(s, e).toFixed(2)}. Now ${activityText(e)}. ${e.tasksDone} task${e.tasksDone === 1 ? '' : 's'} done.`);
        r.xp.style.width = `${Math.min(100, (e.xp / need) * 100)}%`;
        const cost = sim.trainCost(e.id);
        setText(r.train, e.level >= BALANCE.staff.maxLevel ? 'Max level' : `Train ${formatNumber(cost)}`);
        r.train.disabled = e.level >= BALANCE.staff.maxLevel;
        r.train.classList.toggle('cant', s.currencies.coins < cost);
      }
      for (const { t, item } of hireItems) {
        const count = s.restaurant.employees.filter((e) => e.templateId === t.id).length;
        const unlock = t.unlock(s);
        const cost = sim.hireCost(t.id);
        item.update({
          level: t.repeatable ? count : undefined,
          price: formatNumber(cost),
          affordable: s.currencies.coins >= cost,
          shortfall: formatNumber(cost - s.currencies.coins),
          locked: count >= t.maxCount ? null : unlock.ok ? null : unlock.reason,
          maxed: count >= t.maxCount,
          next: t.repeatable ? `${count} of ${t.maxCount} hired` : count ? 'On your team' : '',
          priceLabel: 'Hiring costs',
        });
      }
    },
  };
}

export function recipesPanel(sim: Simulation, app: AppApi): Panel {
  const items = RECIPES.map((r) => ({
    r,
    item: menuItem(RECIPE_EMOJI[r.id] ?? '🍽️', r.name, `${r.ingredients.join(', ')}. Cooked at the ${r.station === 'oven' ? 'oven' : 'drinks counter'} in ${(r.prepMs / 1000).toFixed(1)} s.`, () => {
      const res = sim.unlockRecipe(r.id);
      if (!res.ok) app.toast(res.reason ?? 'Cannot unlock');
    }),
  }));
  const el = h('div', {}, h('p', { class: 'lede' }, 'Guests order from everything on your menu that your kitchen can make.'), h('ul', { class: 'menu' }, ...items.map((x) => x.item.li)));
  return {
    title: 'Recipes',
    el,
    key: () => 'recipes',
    update: () => {
      const s = sim.state;
      const stations = new Set(sim.layout.stations.map((x) => x.type));
      for (const { r, item } of items) {
        const owned = s.recipes.unlocked.includes(r.id);
        const needsStation = !stations.has(r.station);
        const locked = owned ? null : s.restaurant.level < r.unlockLevel ? `Requires restaurant level ${r.unlockLevel}` : null;
        item.update({
          price: formatNumber(r.unlockCost),
          affordable: s.currencies.coins >= r.unlockCost,
          shortfall: formatNumber(r.unlockCost - s.currencies.coins),
          locked,
          maxed: owned,
          next: `Sells for ${formatNumber(dishPrice(s, r))}${owned && needsStation ? '. Buy an Oven in the Shop so the kitchen can make it.' : owned ? '. On the menu.' : needsStation ? '. Also needs an Oven.' : ''}`,
          priceLabel: 'Unlocking costs',
        });
      }
    },
  };
}

export function mapPanel(sim: Simulation): Panel {
  const el = h(
    'div',
    {},
    h('p', { class: 'lede' }, 'Eight cafés along the river. This build lets you run the first one; the rest show what they will need.'),
    ...LOCATIONS.map((l) =>
      h(
        'div',
        { class: 'person' },
        h('span', { class: 'name' }, l.name),
        h('span', {}, l.playable ? h('span', { class: 'tag' }, 'You are here') : h('span', { class: 'tag off' }, 'Not in this build')),
        h('span', { class: 'meta' }, `${l.theme} ${l.modifier} Unlock: ${l.unlockText}.`),
      ),
    ),
  );
  return { title: 'Map', el, key: () => 'map', update: () => void sim };
}

export function collectionPanel(sim: Simulation): Panel {
  const list = h('div', {});
  const progress = h('p', { class: 'lede' });
  const el = h(
    'div',
    {},
    h('h3', {}, 'Achievements'),
    progress,
    list,
    h('h3', {}, 'Collectible capybaras'),
    h('p', { class: 'note' }, 'The capybara album (Common to Mythic) is planned for a later phase and is not in this build. Staff you can hire today: Bram, Kees, Pip and Henk.'),
  );
  let lastKey = '';
  return {
    title: 'Collection',
    el,
    key: () => 'collection',
    update: () => {
      const have = new Set(sim.state.achievements.unlocked);
      setText(progress, `${have.size} of ${ACHIEVEMENTS.length} earned. Each one pays Golden Acorns once.`);
      const k = [...have].join();
      if (k === lastKey) return;
      lastKey = k;
      list.replaceChildren(
        ...ACHIEVEMENTS.map((a) =>
          h(
            'div',
            { class: 'person' },
            h('span', { class: 'name' }, `${have.has(a.id) ? '✓ ' : ''}${a.name}`),
            h('span', {}, h('span', { class: have.has(a.id) ? 'tag' : 'tag off' }, have.has(a.id) ? 'Earned' : `${a.acorns} acorn${a.acorns > 1 ? 's' : ''}`)),
            h('span', { class: 'meta' }, a.description),
          ),
        ),
      );
    },
  };
}

export function prestigePanel(sim: Simulation, app: AppApi): Panel {
  const facts = h('dl', { class: 'facts' });
  const meter = h('i');
  const btn = h('button', { class: 'btn' }, 'Start a new legacy');
  const resets = h('ul', {}, ...prestigePreview(sim.state).resets.map((r) => h('li', {}, r)));
  const keeps = h('ul', {}, ...prestigePreview(sim.state).keeps.map((r) => h('li', {}, r)));
  btn.addEventListener('click', () => {
    const p = prestigePreview(sim.state);
    if (!p.available) return;
    app.confirm({
      title: 'Start a new Capybara Legacy?',
      body: h(
        'div',
        {},
        h('p', {}, `You gain ${p.pointsGained} legacy point${p.pointsGained === 1 ? '' : 's'}, for ${p.newTotalPoints} in total: +${p.newIncomeBonusPct}% to all income, permanently.`),
        h('p', {}, h('strong', {}, 'You lose:')),
        h('ul', {}, ...p.resets.map((r) => h('li', {}, r))),
        h('p', {}, h('strong', {}, 'You keep:')),
        h('ul', {}, ...p.keeps.map((r) => h('li', {}, r))),
        h('p', {}, `Your coins right now: ${formatNumber(sim.state.currencies.coins)}. This cannot be undone.`),
      ),
      confirmLabel: 'Reset and gain legacy',
      danger: true,
      onConfirm: () => {
        if (sim.prestige(true)) app.saveNow();
      },
    });
  });
  const el = h(
    'div',
    {},
    h('p', { class: 'lede' }, 'Retire this café to a younger capybara. You start over with a permanent income bonus.'),
    facts,
    h('div', { class: 'xp', 'aria-hidden': 'true' }, meter),
    h('div', { class: 'row', style: { marginTop: '0.8rem' } }, btn),
    h('h3', {}, 'Resets'),
    resets,
    h('h3', {}, 'Stays with you'),
    keeps,
  );
  return {
    title: 'Capybara Legacy',
    el,
    key: () => 'prestige',
    update: () => {
      const p = prestigePreview(sim.state);
      const rows: Array<[string, string]> = [
        ['Coins earned this run', formatNumber(p.runCoins)],
        ['Needed to retire', formatNumber(BALANCE.prestige.unlockRunCoins)],
        ['Legacy points now', `${sim.state.prestige.legacyPoints}`],
        ['Points you would gain', `${p.pointsGained}`],
        ['Income bonus after', `+${p.newIncomeBonusPct}%`],
      ];
      facts.replaceChildren(...rows.flatMap(([a, b]) => [h('dt', {}, a), h('dd', {}, b)]));
      meter.style.width = `${Math.min(100, (p.runCoins / BALANCE.prestige.unlockRunCoins) * 100)}%`;
      btn.disabled = !p.available;
      setText(btn, p.available ? 'Start a new legacy' : 'Not available yet');
    },
  };
}

export function settingsPanel(sim: Simulation, app: AppApi): Panel {
  const s = () => sim.state.settings;
  const slider = (label: string, get: () => number, set: (v: number) => void, min = 0, max = 1, step = 0.05, fmt = (v: number) => `${Math.round(v * 100)}%`) => {
    const out = h('output', {}, fmt(get()));
    const input = h('input', {
      type: 'range',
      min: String(min),
      max: String(max),
      step: String(step),
      value: String(get()),
      onInput: (e: Event) => {
        const v = Number((e.target as HTMLInputElement).value);
        set(v);
        out.textContent = fmt(v);
        app.applySettings();
      },
    });
    return h('label', { class: 'field' }, h('span', {}, label), input, out);
  };
  const check = (label: string, get: () => boolean, set: (v: boolean) => void) =>
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: get(), onChange: (e: Event) => { set((e.target as HTMLInputElement).checked); app.applySettings(); } }), h('span', {}, label));

  const stats = h('dl', { class: 'facts' });
  const el = h(
    'div',
    {},
    h('h3', {}, 'Sound'),
    slider('Master', () => s().master, (v) => (s().master = v)),
    slider('Music', () => s().music, (v) => (s().music = v)),
    slider('Effects', () => s().sfx, (v) => (s().sfx = v)),
    check('Mute everything', () => s().muted, (v) => (s().muted = v)),
    h('h3', {}, 'Comfort and access'),
    check('Reduce motion', () => s().reducedMotion, (v) => (s().reducedMotion = v)),
    check('High contrast', () => s().highContrast, (v) => (s().highContrast = v)),
    slider('Interface size', () => s().uiScale, (v) => (s().uiScale = v), 0.8, 1.4, 0.05),
    check('Show clicker and restaurant side by side (wide screens)', () => s().splitView, (v) => (s().splitView = v)),
    h('p', { class: 'lede' }, 'Keys: 1 clicker, 2 restaurant, Space or Enter on the capybara to boop, H to help the kitchen.'),
    h('h3', {}, 'Save'),
    h('p', { class: 'lede' }, 'The game saves itself every 30 seconds, after purchases and when you leave the page.'),
    h(
      'div',
      { class: 'row' },
      h('button', { class: 'btn secondary', onClick: () => app.saveNow() }, 'Save now'),
      h('button', { class: 'btn secondary', onClick: () => app.exportSave() }, 'Export'),
      h('button', { class: 'btn secondary', onClick: () => app.importSave() }, 'Import'),
      h('button', { class: 'btn danger', onClick: () => app.resetSave() }, 'Delete save'),
    ),
    h('h3', {}, 'Tutorial'),
    h('button', { class: 'btn quiet', onClick: () => app.replayTutorial() }, 'Show the tutorial again'),
    h('h3', {}, 'Statistics'),
    stats,
  );
  return {
    title: 'Settings',
    el,
    key: () => 'settings',
    update: () => {
      const st = sim.state.stats;
      const rows: Array<[string, string]> = [
        ['Lifetime coins', formatNumber(st.lifetimeCoins)],
        ['From boops', formatNumber(st.clickCoins)],
        ['From auto-boops', formatNumber(st.autoClickCoins)],
        ['Restaurant revenue', formatNumber(st.restaurantRevenue)],
        ['Tips', formatNumber(st.tipsEarned)],
        ['Wages paid', formatNumber(st.wagesPaid)],
        ['Offline earnings', formatNumber(st.offlineCoins)],
        ['Boops', formatNumber(st.totalClicks)],
        ['Best combo', `${st.bestCombo}×`],
        ['Orders paid', formatNumber(st.ordersPaid)],
        ['Guests who walked out', formatNumber(st.customersLost)],
        ['Reputation Stars', `${reputationStars(sim.state)}`],
        ['Time played', formatDuration(st.playTimeMs)],
      ];
      if (stats.childElementCount !== rows.length * 2) stats.replaceChildren(...rows.flatMap(([a, b]) => [h('dt', {}, a), h('dd', {}, b)]));
      else rows.forEach(([, b], i) => setText(stats.children[i * 2 + 1], b));
    },
  };
}

export function buildPanel(tab: Tab, sim: Simulation, app: AppApi): Panel {
  switch (tab) {
    case 'upgrades':
      return upgradesPanel(sim, app);
    case 'shop':
      return shopPanel(sim, app);
    case 'staff':
      return staffPanel(sim, app);
    case 'recipes':
      return recipesPanel(sim, app);
    case 'map':
      return mapPanel(sim);
    case 'collection':
      return collectionPanel(sim);
    case 'prestige':
      return prestigePanel(sim, app);
    case 'settings':
      return settingsPanel(sim, app);
  }
}

export function totalIncomePerSec(s: GameState): number {
  return Math.max(0, s.stats.restaurantNetPerSecEma) + autoClickIncomePerSec(s);
}

