import type { Vec } from '../core/state';
import { isWalkable, tileKey, type Layout } from './layout';

const DIRS: Array<[number, number, number]> = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
];

/**
 * A* on the tile grid, 8-directional without corner cutting.
 * Returns waypoints at tile centres (tile units), excluding the start tile, or null when unreachable.
 */
export function findPath(layout: Layout, from: Vec, to: Vec): Vec[] | null {
  const sx = Math.floor(from.x);
  const sy = Math.floor(from.y);
  const tx = Math.floor(to.x);
  const ty = Math.floor(to.y);
  if (!isWalkable(layout, tx, ty)) return null;
  if (sx === tx && sy === ty) return [{ x: tx + 0.5, y: ty + 0.5 }];

  const n = layout.w * layout.h;
  const g = new Float64Array(n).fill(Infinity);
  const f = new Float64Array(n).fill(Infinity);
  const came = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const open: number[] = [];
  const h = (x: number, y: number) => {
    const dx = Math.abs(x - tx);
    const dy = Math.abs(y - ty);
    return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
  };
  // A start tile may be "blocked" (e.g. a character standing on a chair after a layout change): allow leaving it.
  const start = tileKey(sx, sy);
  g[start] = 0;
  f[start] = h(sx, sy);
  open.push(start);

  while (open.length) {
    // grid is tiny (192 tiles); a linear scan beats a heap here
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (f[open[i]] < f[open[bi]]) bi = i;
    const cur = open[bi];
    open[bi] = open[open.length - 1];
    open.pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cx = cur % layout.w;
    const cy = Math.floor(cur / layout.w);
    if (cx === tx && cy === ty) {
      const out: Vec[] = [];
      let k = cur;
      while (k !== start && k !== -1) {
        out.push({ x: (k % layout.w) + 0.5, y: Math.floor(k / layout.w) + 0.5 });
        k = came[k];
      }
      return out.reverse();
    }
    for (const [dx, dy, cost] of DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!isWalkable(layout, nx, ny)) continue;
      if (dx !== 0 && dy !== 0 && (!isWalkable(layout, cx + dx, cy) || !isWalkable(layout, cx, cy + dy))) continue;
      const nk = tileKey(nx, ny);
      if (closed[nk]) continue;
      const ng = g[cur] + cost;
      if (ng < g[nk]) {
        g[nk] = ng;
        f[nk] = ng + h(nx, ny);
        came[nk] = cur;
        open.push(nk);
      }
    }
  }
  return null;
}

/** Advance `pos` along `path` by `distance` tiles. Consumes reached waypoints. Returns true when the path is done. */
export function moveAlong(pos: Vec, path: Vec[], distance: number): boolean {
  let remaining = distance;
  while (path.length && remaining > 0) {
    const target = path[0];
    const dx = target.x - pos.x;
    const dy = target.y - pos.y;
    const d = Math.hypot(dx, dy);
    if (d <= remaining) {
      pos.x = target.x;
      pos.y = target.y;
      remaining -= d;
      path.shift();
    } else {
      pos.x += (dx / d) * remaining;
      pos.y += (dy / d) * remaining;
      remaining = 0;
    }
  }
  return path.length === 0;
}

export const center = (t: Vec): Vec => ({ x: t.x + 0.5, y: t.y + 0.5 });
