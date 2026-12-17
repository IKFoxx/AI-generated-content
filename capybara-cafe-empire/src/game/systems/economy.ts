import { BALANCE } from '../config/balance';
import type { IncomeSource, SimContext } from '../core/context';
import { sanitizeAmount, scaledCost } from '../core/numbers';
import type { GameState } from '../core/state';
import { reputationStars } from '../core/state';
import type { UpgradeDef } from '../data/upgrades';

export function legacyMultiplier(state: GameState): number {
  return 1 + state.prestige.legacyPoints * BALANCE.prestige.incomeBonusPerPoint;
}

/** The ONLY way coins enter the economy. Everything is sanitised and attributed to a source. */
export function earn(ctx: SimContext, rawAmount: number, source: IncomeSource, seatId?: number, crit?: boolean): number {
  const amount = sanitizeAmount(rawAmount);
  if (amount <= 0) return 0;
  const { state } = ctx;
  state.currencies.coins = sanitizeAmount(state.currencies.coins + amount);
  state.stats.lifetimeCoins = sanitizeAmount(state.stats.lifetimeCoins + amount);
  state.prestige.runCoins = sanitizeAmount(state.prestige.runCoins + amount);
  switch (source) {
    case 'click':
      state.stats.clickCoins += amount;
      break;
    case 'auto':
      state.stats.autoClickCoins += amount;
      break;
    case 'restaurant':
      ctx.runtime.secRevenue += amount;
      break;
    case 'event':
      state.stats.eventCoins += amount;
      break;
    case 'offline':
      state.stats.offlineCoins += amount;
      break;
  }
  ctx.bus.emit('coins', { amount, source, seatId, crit });
  return amount;
}

export function trySpend(state: GameState, cost: number): boolean {
  if (!Number.isFinite(cost) || cost < 0) return false;
  if (state.currencies.coins + 1e-9 < cost) return false;
  state.currencies.coins = Math.max(0, state.currencies.coins - cost);
  state.stats.coinsSpent += cost;
  return true;
}

export function upgradeCost(def: UpgradeDef, level: number): number {
  return scaledCost(def.baseCost, def.growth, level);
}

/* ------------------------------------------------------------------ click economy */
export interface ClickPower {
  base: number;
  multiplier: number;
  critChance: number;
  comboWindowMs: number;
  autoClicksPerSec: number;
}

export function clickPower(state: GameState): ClickPower {
  const lv = state.upgrades.click;
  const base = BALANCE.click.baseCoins + (lv['better-paws'] ?? 0);
  const whiskers = 1 + 0.15 * (lv['golden-whiskers'] ?? 0);
  const happy = 1 + 0.02 * (lv['happy-capybara'] ?? 0) * Math.min(50, reputationStars(state));
  return {
    base,
    multiplier: whiskers * happy * legacyMultiplier(state),
    critChance: Math.min(0.6, BALANCE.click.baseCritChance + 0.02 * (lv['lucky-capybara'] ?? 0)),
    comboWindowMs: BALANCE.click.comboWindowMs + 150 * (lv['spa-day'] ?? 0),
    autoClicksPerSec: 0.5 * (lv['double-tap'] ?? 0),
  };
}

/** Coins of a plain (non-crit, no combo) click — what the HUD shows as "per click". */
export function coinsPerClick(state: GameState): number {
  const p = clickPower(state);
  return p.base * p.multiplier;
}

export function autoClickIncomePerSec(state: GameState): number {
  const p = clickPower(state);
  return p.autoClicksPerSec * p.base * p.multiplier * BALANCE.click.autoClickStrength;
}
