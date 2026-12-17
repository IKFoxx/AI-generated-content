import { BALANCE } from '../config/balance';
import type { ClickResult, SimContext } from '../core/context';
import { autoClickIncomePerSec, clickPower, earn } from './economy';

/**
 * A manual click. `nowWall` is wall-clock ms (combos are about human rhythm, not simulation time).
 * Returns null when the click is rate-limited.
 */
export function performClick(ctx: SimContext, nowWall: number): ClickResult | null {
  const { state } = ctx;
  const c = state.click;
  if (nowWall - c.clickSecondStartWallMs >= 1000 || nowWall < c.clickSecondStartWallMs) {
    c.clickSecondStartWallMs = nowWall;
    c.clicksThisSecond = 0;
  }
  if (c.clicksThisSecond >= BALANCE.click.maxClicksPerSecond) return null;
  c.clicksThisSecond++;

  const p = clickPower(state);
  const gap = nowWall - c.lastClickWallMs;
  c.combo = gap >= 0 && gap <= p.comboWindowMs ? Math.min(BALANCE.click.comboMax, c.combo + 1) : 1;
  c.lastClickWallMs = nowWall;

  const crit = ctx.random() < p.critChance;
  const comboMult = 1 + BALANCE.click.comboBonusPerStep * (c.combo - 1);
  const coins = p.base * p.multiplier * comboMult * (crit ? BALANCE.click.critMultiplier : 1);

  state.stats.totalClicks++;
  if (crit) state.stats.critClicks++;
  state.stats.bestCombo = Math.max(state.stats.bestCombo, c.combo);

  const credited = earn(ctx, coins, 'click', undefined, crit);
  const result = { coins: credited, crit, combo: c.combo };
  ctx.bus.emit('click', result);
  return result;
}

/** Combo decays when the player stops clicking. */
export function tickClick(ctx: SimContext, dtMs: number, nowWall: number): void {
  const { state } = ctx;
  const p = clickPower(state);
  if (state.click.combo > 0 && nowWall - state.click.lastClickWallMs > p.comboWindowMs) state.click.combo = 0;

  // Auto-clicks: accumulate fractional income per step, pay out whole steps every tick (no crits/combos).
  const perSec = autoClickIncomePerSec(state);
  if (perSec > 0) earn(ctx, (perSec * dtMs) / 1000, 'auto');
}
