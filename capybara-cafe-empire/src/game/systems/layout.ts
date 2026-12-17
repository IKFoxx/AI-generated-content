import type { GameState, Vec } from '../core/state';
import type { StationType } from '../data/recipes';
import { MAX_TABLES } from '../data/upgrades';

/**
 * Restaurant layout for the Riverside Café.
 * The layout is *derived* from upgrade levels (slot-based building), so it never needs saving and
 * can't drift out of sync with the save. Free-form furniture placement (edit mode) is a later phase.
 *
 * Grid (16×12 tiles):
 *   rows 0–1   back wall
 *   rows 2–3   kitchen (stations on row 2, cooks stand on row 3)
 *   row 4      counter with the pass at x=8 and an opening at x=13–14
 *   rows 5–10  dining room (tables, chairs, queue along x=1)
 *   row 11     front wall with the door at x=2
 */
export const GRID_W = 16;
export const GRID_H = 12;

export interface Seat {
  id: number;
  tableId: number;
  tile: Vec;
  /** where a waiter stands to serve this seat */
  serviceTile: Vec;
  facing: 1 | -1;
}

export interface Table {
  id: number;
  tile: Vec;
}

export interface Station {
  id: number;
  type: StationType;
  tile: Vec;
  workTile: Vec;
}

export interface Decor {
  kind: 'plant' | 'lights';
  tile: Vec;
}

export interface Layout {
  w: number;
  h: number;
  blocked: Uint8Array;
  tables: Table[];
  seats: Seat[];
  stations: Station[];
  passTile: Vec;
  passKitchenSide: Vec;
  passDiningSide: Vec;
  door: Vec;
  queueSpots: Vec[];
  decor: Decor[];
  idleSpots: Vec[];
  /** increments whenever the layout changes so renderers can rebuild static layers */
  signature: string;
}

const TABLE_SLOTS: Vec[] = [
  { x: 4, y: 7 },
  { x: 8, y: 7 },
  { x: 12, y: 7 },
  { x: 4, y: 9 },
  { x: 8, y: 9 },
  { x: 12, y: 9 },
];
const OVEN_SLOTS: Vec[] = [{ x: 2, y: 2 }, { x: 4, y: 2 }, { x: 6, y: 2 }];
const DRINK_SLOTS: Vec[] = [{ x: 10, y: 2 }, { x: 12, y: 2 }];
const PLANT_SLOTS: Vec[] = [{ x: 14, y: 5 }, { x: 14, y: 10 }, { x: 10, y: 10 }, { x: 6, y: 10 }, { x: 11, y: 5 }];

export const tileKey = (x: number, y: number) => y * GRID_W + x;

export function buildLayout(state: GameState): Layout {
  const lv = state.upgrades.restaurant;
  const tableCount = Math.min(MAX_TABLES, 1 + (lv['extra-table'] ?? 0));
  const ovenCount = Math.min(OVEN_SLOTS.length, lv['oven'] ?? 0);
  const drinkCount = Math.min(DRINK_SLOTS.length, 1 + (lv['drinks-counter'] ?? 0));
  const plantCount = Math.min(PLANT_SLOTS.length, lv['potted-plants'] ?? 0);

  const blocked = new Uint8Array(GRID_W * GRID_H);
  const block = (x: number, y: number) => (blocked[tileKey(x, y)] = 1);

  for (let x = 0; x < GRID_W; x++) {
    block(x, 0);
    block(x, 1);
    block(x, GRID_H - 1);
  }
  for (let y = 0; y < GRID_H; y++) {
    block(0, y);
    block(GRID_W - 1, y);
  }
  // kitchen back row is counters/appliances
  for (let x = 1; x < GRID_W - 1; x++) block(x, 2);
  // the counter between kitchen and dining room, with an opening on the right
  for (let x = 1; x <= 12; x++) block(x, 4);

  const door = { x: 2, y: GRID_H - 1 };
  blocked[tileKey(door.x, door.y)] = 0;

  const tables: Table[] = [];
  const seats: Seat[] = [];
  for (let i = 0; i < tableCount; i++) {
    const t = TABLE_SLOTS[i];
    tables.push({ id: i, tile: t });
    block(t.x, t.y);
    seats.push({ id: i * 2, tableId: i, tile: { x: t.x - 1, y: t.y }, serviceTile: { x: t.x - 1, y: t.y - 1 }, facing: 1 });
    seats.push({ id: i * 2 + 1, tableId: i, tile: { x: t.x + 1, y: t.y }, serviceTile: { x: t.x + 1, y: t.y - 1 }, facing: -1 });
  }

  const stations: Station[] = [];
  for (let i = 0; i < drinkCount; i++) {
    const s = DRINK_SLOTS[i];
    stations.push({ id: 100 + i, type: 'drinks', tile: s, workTile: { x: s.x, y: 3 } });
  }
  for (let i = 0; i < ovenCount; i++) {
    const s = OVEN_SLOTS[i];
    stations.push({ id: 200 + i, type: 'oven', tile: s, workTile: { x: s.x, y: 3 } });
  }

  const decor: Decor[] = [];
  for (let i = 0; i < plantCount; i++) {
    decor.push({ kind: 'plant', tile: PLANT_SLOTS[i] });
    block(PLANT_SLOTS[i].x, PLANT_SLOTS[i].y);
  }

  const layout: Layout = {
    w: GRID_W,
    h: GRID_H,
    blocked,
    tables,
    seats,
    stations,
    passTile: { x: 8, y: 4 },
    passKitchenSide: { x: 8, y: 3 },
    passDiningSide: { x: 8, y: 5 },
    door,
    queueSpots: [{ x: 1, y: 9 }, { x: 1, y: 8 }, { x: 1, y: 7 }, { x: 1, y: 6 }],
    decor,
    idleSpots: [{ x: 9, y: 3 }, { x: 7, y: 3 }, { x: 5, y: 3 }, { x: 3, y: 3 }, { x: 13, y: 6 }, { x: 10, y: 6 }, { x: 6, y: 6 }, { x: 13, y: 3 }, { x: 11, y: 3 }],
    signature: `t${tableCount}o${ovenCount}d${drinkCount}p${plantCount}l${lv['fairy-lights'] ?? 0}c${lv['cozy-cushions'] ?? 0}`,
  };
  return layout;
}

export function isWalkable(layout: Layout, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= layout.w || y >= layout.h) return false;
  return layout.blocked[tileKey(x, y)] === 0;
}

/** Placement validation: every interaction tile must be reachable from the door. Returns unreachable tiles. */
export function validateReachability(layout: Layout): Vec[] {
  const seen = new Uint8Array(layout.w * layout.h);
  const queue: Vec[] = [layout.door];
  seen[tileKey(layout.door.x, layout.door.y)] = 1;
  while (queue.length) {
    const c = queue.shift()!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = c.x + dx;
      const ny = c.y + dy;
      if (!isWalkable(layout, nx, ny) || seen[tileKey(nx, ny)]) continue;
      seen[tileKey(nx, ny)] = 1;
      queue.push({ x: nx, y: ny });
    }
  }
  const required: Vec[] = [
    ...layout.seats.map((s) => s.tile),
    ...layout.seats.map((s) => s.serviceTile),
    ...layout.stations.map((s) => s.workTile),
    layout.passKitchenSide,
    layout.passDiningSide,
    ...layout.queueSpots,
    ...layout.idleSpots,
  ];
  return required.filter((t) => !seen[tileKey(t.x, t.y)]);
}
