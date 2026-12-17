import { Simulation } from '../../src/game/core/simulation';
import { createInitialState } from '../../src/game/core/state';

export const T0 = 1_700_000_000_000;

export function newSim(seed = 12345): Simulation {
  return new Simulation(createInitialState(T0, seed));
}

/** Run the simulation for `ms` of game time in fixed steps (no wall-clock involvement). */
export function run(sim: Simulation, ms: number): void {
  const step = 100;
  for (let t = 0; t < ms; t += step) sim.tick(step);
}

/** A sim with a working, automated restaurant: tables, coffee, oven, muffins, Bram, Kees. */
export function automatedSim(seed = 7): Simulation {
  const sim = newSim(seed);
  sim.state.currencies.coins = 1e6;
  sim.state.restaurant.level = 3;
  for (let i = 0; i < 3; i++) expectOk(sim.buyRestaurantUpgrade('extra-table'));
  expectOk(sim.buyRestaurantUpgrade('oven'));
  expectOk(sim.unlockRecipe('coffee'));
  expectOk(sim.unlockRecipe('berry-muffin'));
  expectOk(sim.hire('bram'));
  expectOk(sim.hire('kees'));
  return sim;
}

export function expectOk(r: { ok: boolean; reason?: string }): void {
  if (!r.ok) throw new Error(`expected ok, got: ${r.reason}`);
}
