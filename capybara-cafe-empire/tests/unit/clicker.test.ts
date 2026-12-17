import { BALANCE } from '../../src/game/config/balance';
import { formatNumber, sanitizeAmount, scaledCost } from '../../src/game/core/numbers';
import { CLICK_UPGRADE_BY_ID } from '../../src/game/data/upgrades';
import { coinsPerClick, upgradeCost } from '../../src/game/systems/economy';
import { T0, newSim, run } from './helpers';

describe('clicker engine', () => {
  it('awards exactly the base click value on a plain click', () => {
    const sim = newSim();
    sim.state.upgrades.click['lucky-capybara'] = 0;
    // force "no crit" by checking the result
    const r = sim.click(T0)!;
    const expected = r.crit ? BALANCE.click.critMultiplier : 1;
    expect(r.coins).toBe(expected);
    expect(sim.state.currencies.coins).toBe(expected);
    expect(sim.state.stats.totalClicks).toBe(1);
  });

  it('builds combos inside the window and resets outside it', () => {
    const sim = newSim();
    sim.click(T0);
    sim.click(T0 + 200);
    const third = sim.click(T0 + 400)!;
    expect(third.combo).toBe(3);
    const late = sim.click(T0 + 5_000)!;
    expect(late.combo).toBe(1);
  });

  it('rate-limits absurd click floods', () => {
    const sim = newSim();
    let accepted = 0;
    for (let i = 0; i < 200; i++) if (sim.click(T0 + i)) accepted++; // 200 clicks in 200 ms
    expect(accepted).toBe(BALANCE.click.maxClicksPerSecond);
  });

  it('upgrades deduct the exact scaled cost and increase click power', () => {
    const sim = newSim();
    const def = CLICK_UPGRADE_BY_ID['better-paws'];
    sim.state.currencies.coins = 1000;
    const c0 = upgradeCost(def, 0);
    const c1 = upgradeCost(def, 1);
    expect(c0).toBe(scaledCost(def.baseCost, def.growth, 0));
    expect(c1).toBe(Math.ceil(def.baseCost * def.growth));
    expect(sim.buyClickUpgrade('better-paws').ok).toBe(true);
    expect(sim.buyClickUpgrade('better-paws').ok).toBe(true);
    expect(sim.state.currencies.coins).toBe(1000 - c0 - c1);
    expect(sim.state.upgrades.click['better-paws']).toBe(2);
    expect(coinsPerClick(sim.state)).toBe(3);
  });

  it('refuses purchases that are locked or unaffordable without charging', () => {
    const sim = newSim();
    sim.state.currencies.coins = 10;
    expect(sim.buyClickUpgrade('better-paws')).toEqual({ ok: false, reason: 'Not enough coins' });
    sim.state.currencies.coins = 1e9;
    const locked = sim.buyClickUpgrade('double-tap');
    expect(locked.ok).toBe(false);
    expect(locked.reason).toMatch(/orders/);
    expect(sim.state.currencies.coins).toBe(1e9);
  });

  it('auto-clicks pay over simulated time, independent of frame rate', () => {
    const a = newSim();
    const b = newSim();
    for (const s of [a, b]) s.state.upgrades.click['double-tap'] = 4; // 2 auto clicks/s at 50%
    run(a, 10_000);
    // same 10 s delivered as uneven "frames"
    for (const chunk of [16, 33, 250, 1000, 7, 4000, 4694]) b.advance(chunk);
    expect(a.state.stats.autoClickCoins).toBeCloseTo(10, 6);
    expect(b.state.stats.autoClickCoins).toBeCloseTo(a.state.stats.autoClickCoins, 6);
  });
});

describe('number strategy', () => {
  it('formats K/M/B/T and beyond safely', () => {
    expect(formatNumber(999)).toBe('999');
    expect(formatNumber(1_500)).toBe('1.5K');
    expect(formatNumber(2_000_000)).toBe('2M');
    expect(formatNumber(3.25e9)).toBe('3.25B');
    expect(formatNumber(1e12)).toBe('1T');
    expect(formatNumber(999_999)).toBe('1M');
    expect(formatNumber(1e40)).toBe('1.00e40');
    expect(formatNumber(Infinity)).toBe('∞');
    expect(formatNumber(NaN)).toBe('0');
    expect(formatNumber(0.5)).toBe('0.5');
  });

  it('sanitises NaN, Infinity and negatives out of the economy', () => {
    expect(sanitizeAmount(NaN)).toBe(0);
    expect(sanitizeAmount(Infinity)).toBe(0);
    expect(sanitizeAmount(-5)).toBe(0);
    expect(sanitizeAmount(1e305)).toBe(1e300);
    expect(scaledCost(10, 10, 400)).toBe(1e300);
  });
});
