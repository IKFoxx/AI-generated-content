import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { BALANCE } from '../../src/game/config/balance';
import { Simulation } from '../../src/game/core/simulation';
import { createInitialState } from '../../src/game/core/state';
import { computeOfflineReward, prestigePreview } from '../../src/game/systems/progression';
import { BACKUP_SLOT, IndexedDbStorage, MAIN_SLOT, MemoryStorage, SaveManager, deserialize, serialize } from '../../src/game/systems/save';
import { checkInvariants } from '../../src/game/systems/restaurant';
import { T0, automatedSim, newSim, run } from './helpers';

describe('view switching and shared state', () => {
  it('switching views has no effect on income (views never create money)', () => {
    const a = automatedSim(31);
    const b = automatedSim(31);
    for (let i = 0; i < 300; i++) {
      run(a, 1000);
      b.state.ui.view = i % 2 ? 'clicker' : 'restaurant';
      run(b, 1000);
      if (i % 7 === 0) b.state.settings.splitView = !b.state.settings.splitView;
    }
    expect(b.state.currencies.coins).toBe(a.state.currencies.coins);
    expect(b.state.stats.ordersPaid).toBe(a.state.stats.ordersPaid);
  });

  it('clicking works while the restaurant runs, and both feed the same wallet', () => {
    const sim = automatedSim(2);
    const start = sim.state.currencies.coins;
    let clickCoins = 0;
    let restaurant = 0;
    sim.bus.on('coins', (e) => {
      if (e.source === 'click') clickCoins += e.amount;
      if (e.source === 'restaurant') restaurant += e.amount;
    });
    for (let i = 0; i < 120; i++) {
      sim.click(T0 + i * 500);
      run(sim, 500);
    }
    expect(clickCoins).toBeGreaterThan(0);
    expect(restaurant).toBeGreaterThan(0);
    const wages = sim.state.stats.wagesPaid;
    expect(sim.state.currencies.coins).toBeCloseTo(start + clickCoins + restaurant - wages, 4);
  });
});

describe('frame driver, tab suspension and offline progress', () => {
  it('fast-forwards short gaps and converts long gaps into a single offline reward', () => {
    const sim = automatedSim(14);
    sim.frame(T0 + 100);
    run(sim, 5 * 60_000); // build up a measured income rate
    sim.state.meta.lastSeenAt = T0 + 200;
    const simBefore = sim.state.time.simMs;
    sim.frame(T0 + 200 + 20_000); // 20 s hidden tab → simulated
    expect(sim.state.time.simMs - simBefore).toBeGreaterThanOrEqual(19_900);

    const coinsBefore = sim.state.currencies.coins;
    const summary = sim.frame(T0 + 200 + 20_000 + 3_600_000); // 1 h away
    expect(summary).not.toBeNull();
    expect(summary!.coins).toBeGreaterThan(0);
    expect(sim.state.currencies.coins - coinsBefore).toBeCloseTo(summary!.coins, 6);
    // a second frame at the same time pays nothing more
    const again = sim.frame(T0 + 200 + 20_000 + 3_600_000);
    expect(again).toBeNull();
    expect(sim.state.currencies.coins - coinsBefore).toBeCloseTo(summary!.coins, 6);
  });

  it('caps offline time, applies efficiency, and ignores negative elapsed time', () => {
    const s = createInitialState(T0);
    s.upgrades.click['double-tap'] = 2; // 1 auto click/s at 0.5 strength = 0.5 coins/s
    const r = computeOfflineReward(s, T0 + 48 * 3_600_000);
    expect(r.capped).toBe(true);
    expect(r.creditedMs).toBe(BALANCE.offline.capHours * 3_600_000);
    expect(r.coins).toBeCloseTo(0.5 * BALANCE.offline.capHours * 3600 * BALANCE.offline.efficiency, 6);
    expect(computeOfflineReward(s, T0 - 50_000).coins).toBe(0);
  });

  it('does not count the restaurant offline without hired cooks', () => {
    const s = createInitialState(T0);
    s.stats.restaurantNetPerSecEma = 10;
    expect(computeOfflineReward(s, T0 + 3_600_000).restaurantCounted).toBe(false);
    expect(computeOfflineReward(s, T0 + 3_600_000).coins).toBe(0);
  });

  it('clock going backwards does not pay and resyncs', () => {
    const sim = newSim();
    sim.state.currencies.coins = 50;
    expect(sim.frame(T0 - 10 * 3_600_000)).toBeNull();
    expect(sim.state.currencies.coins).toBe(50);
    expect(sim.state.meta.lastSeenAt).toBe(T0 - 10 * 3_600_000);
  });
});

describe('save / load', () => {
  it('round-trips a running restaurant mid-service and keeps simulating identically', () => {
    const a = automatedSim(77);
    run(a, 3 * 60_000);
    const text = serialize(a.state, T0);
    const loaded = deserialize(text);
    expect(loaded.ok).toBe(true);
    const b = new Simulation(loaded.state!);
    expect(checkInvariants(b)).toEqual([]);
    run(a, 2 * 60_000);
    run(b, 2 * 60_000);
    expect(b.state.currencies.coins).toBeCloseTo(a.state.currencies.coins, 6);
    expect(b.state.stats.ordersPaid).toBe(a.state.stats.ordersPaid);
  });

  it('rejects tampered saves and recovers from the backup slot', async () => {
    const storage = new MemoryStorage();
    const mgr = new SaveManager(storage);
    const sim = newSim();
    sim.state.currencies.coins = 123;
    await mgr.save(sim.state);
    sim.state.currencies.coins = 456;
    await mgr.save(sim.state);
    // corrupt the main slot
    storage.data.set(MAIN_SLOT, storage.data.get(MAIN_SLOT)!.replace('"coins":456', '"coins":999999'));
    const res = await mgr.load();
    expect(res.source).toBe('backup');
    expect(res.recovered).toBe(true);
    expect(res.state!.currencies.coins).toBe(123);
  });

  it('falls back to a fresh game when everything is garbage', async () => {
    const storage = new MemoryStorage();
    storage.data.set(MAIN_SLOT, '{not json');
    storage.data.set(BACKUP_SLOT, '"hello"');
    const res = await new SaveManager(storage).load();
    expect(res.state).toBeNull();
    expect(res.source).toBe('none');
    expect(res.warnings.length).toBe(2);
  });

  it('migrates v1 prototype saves and repairs invalid fields', () => {
    const v1 = JSON.stringify({ version: 1, coins: 500, totalClicks: 42, upgrades: { 'better-paws': 3 }, lastSeenAt: T0 });
    const res = deserialize(v1);
    expect(res.ok).toBe(true);
    expect(res.state!.version).toBe(2);
    expect(res.state!.currencies.coins).toBe(500);
    expect(res.state!.upgrades.click['better-paws']).toBe(3);
    expect(res.warnings.join(' ')).toMatch(/Migrated/);

    const broken = createInitialState(T0) as unknown as Record<string, any>;
    broken.currencies.coins = 'lots';
    broken.restaurant.customers = [{ nonsense: true }];
    const text = JSON.stringify({ format: 'capybara-cafe-empire-save', version: 2, savedAt: T0, state: broken });
    const fixed = deserialize(text);
    expect(fixed.ok).toBe(true);
    expect(fixed.state!.currencies.coins).toBe(0);
    expect(fixed.state!.restaurant.customers).toEqual([]);
  });

  it('persists through IndexedDB', async () => {
    const mgr = new SaveManager(new IndexedDbStorage(new IDBFactory()));
    const sim = automatedSim(3);
    run(sim, 30_000);
    await mgr.save(sim.state);
    const res = await mgr.load();
    expect(res.source).toBe('main');
    expect(res.state!.restaurant.employees.length).toBe(sim.state.restaurant.employees.length);
    expect(res.state!.currencies.coins).toBe(sim.state.currencies.coins);
  });
});

describe('achievements, events and prestige', () => {
  it('grants achievements exactly once', () => {
    const sim = newSim();
    sim.click(T0);
    run(sim, 2_000);
    const acorns = sim.state.currencies.goldenAcorns;
    expect(sim.state.achievements.unlocked).toContain('first-click');
    run(sim, 10_000);
    sim.click(T0 + 10_000);
    run(sim, 2_000);
    expect(sim.state.achievements.unlocked.filter((a) => a === 'first-click').length).toBe(1);
    expect(sim.state.currencies.goldenAcorns).toBe(acorns);
  });

  it('golden capybara can be claimed only once', () => {
    const sim = newSim();
    run(sim, BALANCE.events.goldenCapybara.firstAfterMs + 200);
    const ev = sim.state.events.active.find((e) => e.eventId === 'goldenCapybara');
    expect(ev).toBeDefined();
    expect(sim.claimGolden(ev!.instanceId)).not.toBeNull();
    expect(sim.claimGolden(ev!.instanceId)).toBeNull();
    expect(sim.state.stats.goldenCapybarasCaught).toBe(1);
  });

  it('prestige requires confirmation and resets only the listed fields', () => {
    const sim = automatedSim(4);
    run(sim, 60_000);
    sim.state.prestige.runCoins = BALANCE.prestige.unlockRunCoins * 4;
    sim.state.currencies.goldenAcorns = 17;
    sim.state.achievements.unlocked.push('first-click');
    const preview = prestigePreview(sim.state);
    expect(preview.available).toBe(true);
    expect(preview.pointsGained).toBe(Math.floor(Math.sqrt((BALANCE.prestige.unlockRunCoins * 4) / BALANCE.prestige.pointsDivisor)));

    expect(sim.prestige(false)).toBe(false); // no silent reset
    expect(sim.state.restaurant.employees.length).toBeGreaterThan(1);

    const lifetime = sim.state.stats.lifetimeCoins;
    expect(sim.prestige(true, T0)).toBe(true);
    const s = sim.state;
    expect(s.currencies.coins).toBe(0);
    expect(s.upgrades.click).toEqual({});
    expect(s.upgrades.restaurant).toEqual({});
    expect(s.recipes.unlocked).toEqual(['lemonade']);
    expect(s.restaurant.employees.map((e) => e.role)).toEqual(['owner']);
    expect(s.currencies.reputation).toBe(0);
    // kept
    expect(s.currencies.goldenAcorns).toBeGreaterThanOrEqual(17);
    expect(s.achievements.unlocked).toContain('first-click');
    expect(s.prestige.legacyPoints).toBe(preview.pointsGained);
    expect(s.stats.lifetimeCoins).toBe(lifetime);
    expect(sim.click(T0 + 99_999)!.coins).toBeGreaterThan(1); // legacy bonus applies
  });
});
