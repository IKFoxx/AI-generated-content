import { BALANCE, SIM_STEP_MS } from '../config/balance';
import { CLICK_UPGRADE_BY_ID, RESTAURANT_UPGRADE_BY_ID, type UpgradeDef } from '../data/upgrades';
import { RECIPE_BY_ID } from '../data/recipes';
import { EMPLOYEE_TEMPLATE_BY_ID, GENERATED_NAMES, GENERATED_PERSONALITIES } from '../data/employees';
import { EventBus } from './bus';
import type { ClickResult, OfflineSummary, SimContext, SimEvents } from './context';
import { nextRandom } from './rng';
import type { GameState } from './state';
import { buildLayout, type Layout } from '../systems/layout';
import { performClick, tickClick } from '../systems/click';
import { trySpend, upgradeCost } from '../systems/economy';
import {
  createEmployee,
  dismissEmployee,
  helpCook,
  repairRestaurant,
  tickRestaurant,
} from '../systems/restaurant';
import {
  applyOfflineProgress,
  checkAchievements,
  claimGoldenCapybara,
  performPrestige,
  tickEvents,
} from '../systems/progression';

export interface PurchaseResult {
  ok: boolean;
  reason?: string;
}

/**
 * The simulation owns the game state and advances it in fixed steps. It knows nothing about Phaser.
 * Both views read from it; neither view ever creates income on its own, which is what guarantees
 * that switching or splitting views can't duplicate payouts.
 */
export class Simulation implements SimContext {
  state: GameState;
  layout: Layout;
  readonly bus = new EventBus<SimEvents>();
  runtime = { secRevenue: 0, secWages: 0, secTimerMs: 0, achievementTimerMs: 0 };
  private accumulator = 0;
  /** wall clock of the latest frame, used for combo timing inside ticks */
  private wallNow = 0;

  constructor(state: GameState) {
    this.state = state;
    this.layout = buildLayout(state);
    repairRestaurant(this);
  }

  random = (): number => nextRandom(this.state);

  /** Swap in a different state (load/import/prestige). Listeners stay registered. */
  replaceState(state: GameState): void {
    this.state = state;
    this.layout = buildLayout(state);
    this.accumulator = 0;
    this.runtime = { secRevenue: 0, secWages: 0, secTimerMs: 0, achievementTimerMs: 0 };
    repairRestaurant(this);
    this.bus.emit('layoutChanged', { signature: this.layout.signature });
    this.bus.emit('stateReplaced', {});
  }

  /**
   * Drive the simulation from a wall clock. Short gaps are simulated step by step; long gaps (tab hidden,
   * computer asleep, page closed) become a single offline reward. Returns the offline summary if one applied.
   */
  frame(nowWall: number): OfflineSummary | null {
    this.wallNow = nowWall;
    const gap = nowWall - this.state.meta.lastSeenAt;
    if (!Number.isFinite(gap) || gap < 0) {
      // clock moved backwards: never trust negative time, just resync
      this.state.meta.lastSeenAt = nowWall;
      return null;
    }
    if (gap > BALANCE.maxCatchUpMs) {
      const summary = applyOfflineProgress(this, nowWall);
      if (summary) this.bus.emit('offline', summary);
      return summary;
    }
    this.state.meta.lastSeenAt = nowWall;
    this.advance(gap);
    return null;
  }

  /** Advance simulated time by `ms` in fixed steps. */
  advance(ms: number): void {
    this.accumulator += Math.max(0, Math.min(ms, BALANCE.maxCatchUpMs));
    while (this.accumulator >= SIM_STEP_MS) {
      this.accumulator -= SIM_STEP_MS;
      this.tick(SIM_STEP_MS);
    }
  }

  tick(dt: number): void {
    const s = this.state;
    s.time.simMs += dt;
    s.stats.playTimeMs += dt;
    tickClick(this, dt, this.wallNow || s.time.simMs);
    tickRestaurant(this, dt);
    tickEvents(this);

    this.runtime.secTimerMs += dt;
    if (this.runtime.secTimerMs >= 1000) {
      const secs = this.runtime.secTimerMs / 1000;
      const net = (this.runtime.secRevenue - this.runtime.secWages) / secs;
      // ~2-minute moving average of actual restaurant net income
      s.stats.restaurantNetPerSecEma += (net - s.stats.restaurantNetPerSecEma) / 120;
      this.runtime.secRevenue = 0;
      this.runtime.secWages = 0;
      this.runtime.secTimerMs = 0;
    }
    this.runtime.achievementTimerMs += dt;
    if (this.runtime.achievementTimerMs >= 1000) {
      this.runtime.achievementTimerMs = 0;
      checkAchievements(this);
    }
  }

  /* ------------------------------------------------------------- player actions */

  click(nowWall = Date.now()): ClickResult | null {
    return performClick(this, nowWall);
  }

  private buyLeveled(def: UpgradeDef | undefined, levels: Record<string, number>, kind: 'click' | 'restaurant'): PurchaseResult {
    if (!def) return { ok: false, reason: 'Unknown upgrade' };
    const level = levels[def.id] ?? 0;
    if (level >= def.maxLevel) return { ok: false, reason: 'Max level' };
    const unlock = def.unlock(this.state);
    if (!unlock.ok) return { ok: false, reason: unlock.reason };
    if (!trySpend(this.state, upgradeCost(def, level))) return { ok: false, reason: 'Not enough coins' };
    levels[def.id] = level + 1;
    this.bus.emit('purchase', { kind, id: def.id });
    return { ok: true };
  }

  buyClickUpgrade(id: string): PurchaseResult {
    return this.buyLeveled(CLICK_UPGRADE_BY_ID[id], this.state.upgrades.click, 'click');
  }

  buyRestaurantUpgrade(id: string): PurchaseResult {
    const res = this.buyLeveled(RESTAURANT_UPGRADE_BY_ID[id], this.state.upgrades.restaurant, 'restaurant');
    if (res.ok) this.rebuildLayout();
    return res;
  }

  unlockRecipe(id: string): PurchaseResult {
    const r = RECIPE_BY_ID[id];
    if (!r) return { ok: false, reason: 'Unknown recipe' };
    if (this.state.recipes.unlocked.includes(id)) return { ok: false, reason: 'Already unlocked' };
    if (this.state.restaurant.level < r.unlockLevel) return { ok: false, reason: `Requires restaurant level ${r.unlockLevel}` };
    if (!trySpend(this.state, r.unlockCost)) return { ok: false, reason: 'Not enough coins' };
    this.state.recipes.unlocked.push(id);
    this.bus.emit('purchase', { kind: 'recipe', id });
    return { ok: true };
  }

  hire(templateId: string): PurchaseResult {
    const t = EMPLOYEE_TEMPLATE_BY_ID[templateId];
    if (!t || t.role === 'owner') return { ok: false, reason: 'Unknown staff' };
    const count = this.state.restaurant.employees.filter((e) => e.templateId === templateId).length;
    if (count >= t.maxCount) return { ok: false, reason: 'Already hired' };
    const unlock = t.unlock(this.state);
    if (!unlock.ok) return { ok: false, reason: unlock.reason };
    const cost = t.repeatable ? Math.ceil(t.hireCost * Math.pow(1.8, count)) : t.hireCost;
    if (!trySpend(this.state, cost)) return { ok: false, reason: 'Not enough coins' };
    if (t.repeatable) {
      const used = new Set(this.state.restaurant.employees.map((e) => e.name));
      const pool = GENERATED_NAMES.filter((n) => !used.has(n));
      const name = pool[Math.floor(this.random() * pool.length)] ?? `${t.name} ${count + 1}`;
      const personality = GENERATED_PERSONALITIES[Math.floor(this.random() * GENERATED_PERSONALITIES.length)];
      createEmployee(this, templateId, name, personality);
    } else {
      createEmployee(this, templateId);
    }
    this.state.stats.staffHired++;
    this.bus.emit('purchase', { kind: 'hire', id: templateId });
    return { ok: true };
  }

  hireCost(templateId: string): number {
    const t = EMPLOYEE_TEMPLATE_BY_ID[templateId];
    const count = this.state.restaurant.employees.filter((e) => e.templateId === templateId).length;
    return t.repeatable ? Math.ceil(t.hireCost * Math.pow(1.8, count)) : t.hireCost;
  }

  trainCost(employeeId: number): number {
    const e = this.state.restaurant.employees.find((x) => x.id === employeeId);
    if (!e) return Infinity;
    const t = EMPLOYEE_TEMPLATE_BY_ID[e.templateId];
    const base = Math.max(40, t.hireCost);
    return Math.ceil(base * BALANCE.staff.trainCostFactor * Math.pow(BALANCE.staff.trainCostGrowth, e.level - 1));
  }

  train(employeeId: number): PurchaseResult {
    const e = this.state.restaurant.employees.find((x) => x.id === employeeId);
    if (!e) return { ok: false, reason: 'Unknown employee' };
    if (e.level >= BALANCE.staff.maxLevel) return { ok: false, reason: 'Max level' };
    if (!trySpend(this.state, this.trainCost(employeeId))) return { ok: false, reason: 'Not enough coins' };
    e.level++;
    e.xp = 0;
    this.bus.emit('staffLevelUp', { employeeId: e.id, name: e.name, level: e.level });
    this.bus.emit('purchase', { kind: 'train', id: String(employeeId) });
    return { ok: true };
  }

  dismiss(employeeId: number): PurchaseResult {
    const ok = dismissEmployee(this, employeeId);
    if (ok) this.bus.emit('purchase', { kind: 'fire', id: String(employeeId) });
    return ok ? { ok } : { ok, reason: 'Cannot dismiss' };
  }

  helpCook(orderId: number): boolean {
    return helpCook(this, orderId);
  }

  claimGolden(instanceId: number) {
    return claimGoldenCapybara(this, instanceId);
  }

  prestige(confirmed: boolean, nowWall = Date.now()): boolean {
    const next = performPrestige(this.state, confirmed, nowWall);
    if (!next) return false;
    const points = next.prestige.legacyPoints - this.state.prestige.legacyPoints;
    this.replaceState(next);
    checkAchievements(this);
    this.bus.emit('prestige', { points });
    return true;
  }

  private rebuildLayout(): void {
    const before = this.layout.signature;
    this.layout = buildLayout(this.state);
    if (before !== this.layout.signature) {
      repairRestaurant(this);
      this.bus.emit('layoutChanged', { signature: this.layout.signature });
    }
  }
}
