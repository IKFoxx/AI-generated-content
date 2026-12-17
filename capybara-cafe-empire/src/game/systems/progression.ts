import { BALANCE } from '../config/balance';
import type { OfflineSummary, SimContext } from '../core/context';
import { createInitialState, STARTER_RECIPES, type ActiveEvent, type GameState } from '../core/state';
import { ACHIEVEMENTS } from '../data/content';
import { autoClickIncomePerSec, coinsPerClick, earn } from './economy';

/* ================================================================== achievements */

/** Grants each achievement exactly once. Safe to call any number of times. */
export function checkAchievements(ctx: SimContext): string[] {
  const { state } = ctx;
  const granted: string[] = [];
  const have = new Set(state.achievements.unlocked);
  for (const a of ACHIEVEMENTS) {
    if (have.has(a.id) || !a.check(state)) continue;
    state.achievements.unlocked.push(a.id);
    have.add(a.id);
    state.currencies.goldenAcorns += a.acorns;
    granted.push(a.id);
    ctx.bus.emit('achievement', { id: a.id, name: a.name, acorns: a.acorns });
  }
  return granted;
}

/* ================================================================== events */

function randomBetween(ctx: SimContext, a: number, b: number): number {
  return a + ctx.random() * (b - a);
}

export function tickEvents(ctx: SimContext): void {
  const { state } = ctx;
  const now = state.time.simMs;
  const E = BALANCE.events;
  const ev = state.events;

  for (const a of [...ev.active]) {
    if (now >= a.endsSimMs) {
      ev.active = ev.active.filter((x) => x.instanceId !== a.instanceId);
      ctx.bus.emit('eventEnded', { event: a });
    }
  }

  const start = (eventId: ActiveEvent['eventId'], duration: number) => {
    const a: ActiveEvent = { instanceId: ev.nextInstanceId++, eventId, startedSimMs: now, endsSimMs: now + duration, claimed: false };
    ev.active.push(a);
    ctx.bus.emit('eventStarted', { event: a });
  };

  if (now >= ev.nextGoldenAtSimMs) {
    ev.nextGoldenAtSimMs = now + randomBetween(ctx, E.goldenCapybara.cooldownMinMs, E.goldenCapybara.cooldownMaxMs);
    if (!ev.active.some((a) => a.eventId === 'goldenCapybara')) start('goldenCapybara', E.goldenCapybara.durationMs);
  }
  // Lunch Rush needs a restaurant that can actually serve a crowd
  if (now >= ev.nextLunchRushAtSimMs) {
    ev.nextLunchRushAtSimMs = now + randomBetween(ctx, E.lunchRush.cooldownMinMs, E.lunchRush.cooldownMaxMs);
    if (ctx.layout.seats.length >= 4 && !ev.active.some((a) => a.eventId === 'lunchRush')) start('lunchRush', E.lunchRush.durationMs);
  }
}

/** Approximate total income per second used by event rewards (restaurant EMA + auto-clicks + 2 manual clicks/s). */
export function estimatedIncomePerSec(state: GameState): number {
  return Math.max(0, state.stats.restaurantNetPerSecEma) + autoClickIncomePerSec(state) + 2 * coinsPerClick(state);
}

export function claimGoldenCapybara(ctx: SimContext, instanceId: number): { coins: number; acorns: number } | null {
  const { state } = ctx;
  const a = state.events.active.find((x) => x.instanceId === instanceId && x.eventId === 'goldenCapybara');
  if (!a || a.claimed) return null;
  a.claimed = true;
  state.events.active = state.events.active.filter((x) => x.instanceId !== instanceId);
  const G = BALANCE.events.goldenCapybara;
  const coins = earn(ctx, Math.max(G.minReward, estimatedIncomePerSec(state) * G.rewardSecondsOfIncome), 'event');
  const acorns = ctx.random() < G.acornChance ? 1 : 0;
  state.currencies.goldenAcorns += acorns;
  state.stats.goldenCapybarasCaught++;
  ctx.bus.emit('goldenCaught', { coins, acorns });
  return { coins, acorns };
}

/* ================================================================== offline progress */

export function hasRestaurantAutomation(state: GameState): boolean {
  const roles = new Set(state.restaurant.employees.map((e) => e.role));
  return roles.has('chef') || roles.has('barista');
}

/**
 * Pure calculation of offline rewards. Negative elapsed time (clock moved backwards) yields nothing.
 * The restaurant only counts while away if you have hired cooking staff (the owner is away too).
 * Rate is the *measured* net restaurant income (moving average), so offline never pays more than play did.
 */
export function computeOfflineReward(state: GameState, nowWall: number): OfflineSummary {
  const O = BALANCE.offline;
  const elapsed = nowWall - state.meta.lastSeenAt;
  const safeElapsed = Number.isFinite(elapsed) && elapsed > 0 ? elapsed : 0;
  const capMs = O.capHours * 3_600_000;
  const credited = Math.min(safeElapsed, capMs);
  const restaurantCounted = hasRestaurantAutomation(state);
  const restaurantPerSec = restaurantCounted ? Math.max(0, state.stats.restaurantNetPerSecEma) : 0;
  const autoClickPerSec = autoClickIncomePerSec(state);
  const coins = (restaurantPerSec + autoClickPerSec) * (credited / 1000) * O.efficiency;
  return { elapsedMs: safeElapsed, creditedMs: credited, coins, restaurantPerSec, autoClickPerSec, restaurantCounted, capped: safeElapsed > capMs };
}

/** Applies offline rewards once: lastSeenAt moves to now, so a second call credits nothing. */
export function applyOfflineProgress(ctx: SimContext, nowWall: number): OfflineSummary | null {
  const { state } = ctx;
  const summary = computeOfflineReward(state, nowWall);
  state.meta.lastSeenAt = Math.max(nowWall, 0);
  if (summary.elapsedMs < BALANCE.offline.minSeconds * 1000) return null;
  summary.coins = earn(ctx, summary.coins, 'offline');
  state.meta.lastOfflineClaimAt = nowWall;
  // the world kept moving while away: start a fresh service (customers who were mid-visit have gone home)
  return summary;
}

/* ================================================================== prestige: Capybara Legacy */

export interface PrestigePreview {
  available: boolean;
  requirement: string;
  runCoins: number;
  pointsGained: number;
  newTotalPoints: number;
  newIncomeBonusPct: number;
  resets: string[];
  keeps: string[];
}

export function prestigePointsFor(runCoins: number): number {
  if (runCoins < BALANCE.prestige.unlockRunCoins) return 0;
  return Math.floor(Math.sqrt(runCoins / BALANCE.prestige.pointsDivisor));
}

export const PRESTIGE_RESETS = [
  'Coins',
  'Click upgrades',
  'Restaurant upgrades (tables, ovens, decor…)',
  'Unlocked recipes (back to Lemonade)',
  'Hired staff (Bram, Kees, Pip, Henk…)',
  'Restaurant level, XP and Reputation Stars',
  'Customers and orders in progress',
];
export const PRESTIGE_KEEPS = ['Golden Acorns', 'Achievements', 'Legacy points (and their income bonus)', 'Lifetime statistics', 'Settings'];

export function prestigePreview(state: GameState): PrestigePreview {
  const points = prestigePointsFor(state.prestige.runCoins);
  const total = state.prestige.legacyPoints + points;
  return {
    available: points > 0,
    requirement: `Earn ${BALANCE.prestige.unlockRunCoins.toLocaleString('en-US')} coins in this run`,
    runCoins: state.prestige.runCoins,
    pointsGained: points,
    newTotalPoints: total,
    newIncomeBonusPct: Math.round(total * BALANCE.prestige.incomeBonusPerPoint * 100),
    resets: PRESTIGE_RESETS,
    keeps: PRESTIGE_KEEPS,
  };
}

/**
 * Performs prestige. Requires `confirmed === true` — the UI only passes it after an explicit confirmation dialog.
 * Returns the new state (caller swaps it in) or null when not allowed.
 */
export function performPrestige(state: GameState, confirmed: boolean, nowWall: number): GameState | null {
  if (confirmed !== true) return null;
  const points = prestigePointsFor(state.prestige.runCoins);
  if (points <= 0) return null;
  const fresh = createInitialState(nowWall, state.rngState);
  fresh.meta = { ...state.meta, lastSeenAt: nowWall };
  fresh.currencies.goldenAcorns = state.currencies.goldenAcorns;
  fresh.achievements = { unlocked: [...state.achievements.unlocked] };
  fresh.prestige = { legacyPoints: state.prestige.legacyPoints + points, timesPrestiged: state.prestige.timesPrestiged + 1, runCoins: 0 };
  fresh.stats = { ...state.stats, restaurantNetPerSecEma: 0 };
  fresh.settings = { ...state.settings };
  fresh.tutorial = { ...state.tutorial };
  fresh.recipes = { unlocked: [...STARTER_RECIPES] };
  fresh.ui = { ...state.ui };
  return fresh;
}
