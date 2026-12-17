/** Deterministic mulberry32 RNG whose state lives inside GameState, so saves replay identically. */
export function nextRandom(holder: { rngState: number }): number {
  let t = (holder.rngState = (holder.rngState + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function randomInt(holder: { rngState: number }, minInclusive: number, maxInclusive: number): number {
  return minInclusive + Math.floor(nextRandom(holder) * (maxInclusive - minInclusive + 1));
}

export function weightedPick<T>(holder: { rngState: number }, items: readonly T[], weight: (item: T) => number): T {
  const total = items.reduce((sum, it) => sum + Math.max(0, weight(it)), 0);
  let roll = nextRandom(holder) * total;
  for (const it of items) {
    roll -= Math.max(0, weight(it));
    if (roll <= 0) return it;
  }
  return items[items.length - 1];
}
