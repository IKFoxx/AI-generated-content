import { sanitizeAmount } from '../core/numbers';
import { createInitialState, SAVE_VERSION, type GameState } from '../core/state';

/**
 * Save format (see docs/SAVE_SCHEMA.md)
 *   { format: 'capybara-cafe-empire-save', version, savedAt, checksum, state }
 * - checksum = FNV-1a of JSON.stringify(state); a mismatch marks the save as corrupted
 * - older versions are migrated step by step (v1 → v2 …)
 * - after migration, the state is deep-merged onto a fresh default state so missing/invalid fields are repaired
 */
export const SAVE_FORMAT = 'capybara-cafe-empire-save';

export interface SaveEnvelope {
  format: typeof SAVE_FORMAT;
  version: number;
  savedAt: number;
  checksum: string;
  state: unknown;
}

export interface LoadResult {
  ok: boolean;
  state: GameState | null;
  warnings: string[];
  error?: string;
}

export function checksum(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function serialize(state: GameState, nowWall = Date.now()): string {
  const body = JSON.stringify(state);
  const envelope = `{"format":"${SAVE_FORMAT}","version":${SAVE_VERSION},"savedAt":${nowWall},"checksum":"${checksum(body)}","state":${body}}`;
  return envelope;
}

/* ------------------------------------------------------------------ migrations */

/** v1 = the Phase-1 prototype schema: a flat object with coins, upgrade levels and a timestamp. */
interface SaveV1 {
  version: 1;
  coins?: number;
  totalClicks?: number;
  upgrades?: Record<string, number>;
  lastSeenAt?: number;
}

type Migration = (input: Record<string, unknown>) => Record<string, unknown>;

const MIGRATIONS: Record<number, Migration> = {
  1: (raw) => {
    const v1 = raw as unknown as SaveV1;
    const now = typeof v1.lastSeenAt === 'number' ? v1.lastSeenAt : Date.now();
    const s = createInitialState(now);
    s.currencies.coins = sanitizeAmount(v1.coins ?? 0);
    s.stats.totalClicks = Math.max(0, Math.floor(v1.totalClicks ?? 0));
    s.upgrades.click = { ...(v1.upgrades ?? {}) };
    s.version = 2;
    return s as unknown as Record<string, unknown>;
  },
};

export function migrate(raw: Record<string, unknown>, fromVersion: number, warnings: string[]): Record<string, unknown> {
  let data = raw;
  let v = fromVersion;
  while (v < SAVE_VERSION) {
    const step = MIGRATIONS[v];
    if (!step) throw new Error(`No migration from save version ${v}`);
    data = step(data);
    v++;
    warnings.push(`Migrated save from version ${v - 1} to ${v}`);
  }
  return data;
}

/* ------------------------------------------------------------------ repair */

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Deep-merge `loaded` onto `defaults`: keeps the default's shape and types, takes loaded values when the type matches,
 * and sanitises numbers. Empty default objects (records like upgrade levels) accept any numeric entries.
 */
function mergeDefaults(defaults: unknown, loaded: unknown, path: string, warnings: string[]): unknown {
  if (typeof defaults === 'number') {
    if (typeof loaded === 'number' && Number.isFinite(loaded)) return Math.min(Math.max(loaded, -1e300), 1e300);
    if (loaded !== undefined) warnings.push(`Repaired invalid number at ${path}`);
    return defaults;
  }
  if (typeof defaults === 'string' || typeof defaults === 'boolean') {
    if (typeof loaded === typeof defaults) return loaded;
    if (loaded !== undefined) warnings.push(`Repaired invalid value at ${path}`);
    return defaults;
  }
  if (Array.isArray(defaults)) {
    if (Array.isArray(loaded)) return loaded;
    if (loaded !== undefined) warnings.push(`Repaired invalid list at ${path}`);
    return defaults;
  }
  if (isPlainObject(defaults)) {
    if (!isPlainObject(loaded)) {
      if (loaded !== undefined) warnings.push(`Repaired invalid object at ${path}`);
      return defaults;
    }
    const keys = Object.keys(defaults);
    if (keys.length === 0) {
      // a record: keep finite numeric entries only
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(loaded)) {
        if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
      }
      return out;
    }
    const out: Record<string, unknown> = {};
    for (const k of keys) out[k] = mergeDefaults(defaults[k], loaded[k], `${path}.${k}`, warnings);
    return out;
  }
  return loaded ?? defaults;
}

function sanitizeEntities(state: GameState, warnings: string[]): void {
  const r = state.restaurant;
  const okVec = (v: unknown) => isPlainObject(v) && Number.isFinite(v.x) && Number.isFinite(v.y);
  const before = r.customers.length + r.orders.length + r.employees.length;
  r.customers = r.customers.filter((c) => isPlainObject(c) && Number.isFinite(c.id) && okVec(c.pos) && Array.isArray(c.path));
  r.orders = r.orders.filter((o) => isPlainObject(o) && Number.isFinite(o.id) && typeof o.recipeId === 'string');
  r.employees = r.employees.filter((e) => isPlainObject(e) && Number.isFinite(e.id) && okVec(e.pos) && Array.isArray(e.path));
  const after = r.customers.length + r.orders.length + r.employees.length;
  if (after !== before) warnings.push(`Dropped ${before - after} damaged restaurant entities`);
  const maxId = Math.max(0, ...r.customers.map((c) => c.id), ...r.orders.map((o) => o.id), ...r.employees.map((e) => e.id));
  if (r.nextId <= maxId) r.nextId = maxId + 1;
  for (const k of ['coins', 'goldenAcorns', 'reputation'] as const) {
    if (state.currencies[k] < 0) {
      state.currencies[k] = 0;
      warnings.push(`Repaired negative ${k}`);
    }
  }
  state.recipes.unlocked = [...new Set(state.recipes.unlocked.filter((x) => typeof x === 'string'))];
  if (!state.recipes.unlocked.includes('lemonade')) state.recipes.unlocked.unshift('lemonade');
  state.achievements.unlocked = [...new Set(state.achievements.unlocked.filter((x) => typeof x === 'string'))];
}

export function deserialize(text: string): LoadResult {
  const warnings: string[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, state: null, warnings, error: 'Save is not valid JSON' };
  }
  if (!isPlainObject(parsed)) return { ok: false, state: null, warnings, error: 'Save is not an object' };

  let raw: Record<string, unknown>;
  let version: number;
  if (parsed.format === SAVE_FORMAT) {
    if (!isPlainObject(parsed.state)) return { ok: false, state: null, warnings, error: 'Save has no state' };
    if (typeof parsed.checksum === 'string' && parsed.checksum !== checksum(JSON.stringify(parsed.state))) {
      return { ok: false, state: null, warnings, error: 'Checksum mismatch (save is corrupted or was edited)' };
    }
    raw = parsed.state;
    version = typeof parsed.version === 'number' ? parsed.version : 1;
  } else if (parsed.version === 1) {
    raw = parsed; // bare prototype (v1) save
    version = 1;
  } else {
    return { ok: false, state: null, warnings, error: 'Unrecognised save format' };
  }
  if (version > SAVE_VERSION) return { ok: false, state: null, warnings, error: `Save is from a newer game version (${version})` };

  try {
    const migrated = migrate(raw, version, warnings);
    const defaults = createInitialState(typeof migrated.meta === 'object' ? Date.now() : Date.now());
    const merged = mergeDefaults(defaults, migrated, 'state', warnings) as GameState;
    merged.version = SAVE_VERSION;
    sanitizeEntities(merged, warnings);
    return { ok: true, state: merged, warnings };
  } catch (err) {
    return { ok: false, state: null, warnings, error: (err as Error).message };
  }
}

/* ------------------------------------------------------------------ storage (IndexedDB with localStorage fallback) */

const DB_NAME = 'capybara-cafe-empire';
const STORE = 'saves';
export const MAIN_SLOT = 'slot1';
export const BACKUP_SLOT = 'slot1-backup';

export interface SaveStorage {
  read(key: string): Promise<string | null>;
  write(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export class IndexedDbStorage implements SaveStorage {
  private dbPromise: Promise<IDBDatabase> | null = null;
  constructor(private factory: IDBFactory = indexedDB) {}

  private db(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = new Promise((resolve, reject) => {
        const req = this.factory.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return this.dbPromise;
  }

  private async run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
    const db = await this.db();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result as T);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  async read(key: string): Promise<string | null> {
    const v = await this.run<unknown>('readonly', (s) => s.get(key));
    return typeof v === 'string' ? v : null;
  }
  async write(key: string, value: string): Promise<void> {
    await this.run('readwrite', (s) => s.put(value, key));
  }
  async remove(key: string): Promise<void> {
    await this.run('readwrite', (s) => s.delete(key));
  }
}

export class LocalStorageFallback implements SaveStorage {
  async read(key: string) {
    return localStorage.getItem(`cce:${key}`);
  }
  async write(key: string, value: string) {
    localStorage.setItem(`cce:${key}`, value);
  }
  async remove(key: string) {
    localStorage.removeItem(`cce:${key}`);
  }
}

export class MemoryStorage implements SaveStorage {
  data = new Map<string, string>();
  async read(key: string) {
    return this.data.get(key) ?? null;
  }
  async write(key: string, value: string) {
    this.data.set(key, value);
  }
  async remove(key: string) {
    this.data.delete(key);
  }
}

export function defaultStorage(): SaveStorage {
  try {
    if (typeof indexedDB !== 'undefined') return new IndexedDbStorage();
  } catch {
    /* private mode etc. */
  }
  try {
    if (typeof localStorage !== 'undefined') return new LocalStorageFallback();
  } catch {
    /* ignore */
  }
  return new MemoryStorage();
}

export class SaveManager {
  private writing: Promise<void> = Promise.resolve();
  constructor(private storage: SaveStorage) {}

  /** Writes are serialised; the previous good save is rotated into the backup slot first. */
  save(state: GameState, nowWall = Date.now()): Promise<void> {
    state.meta.saveCount++;
    const text = serialize(state, nowWall);
    this.writing = this.writing
      .catch(() => undefined)
      .then(async () => {
        const previous = await this.storage.read(MAIN_SLOT);
        if (previous && deserialize(previous).ok) await this.storage.write(BACKUP_SLOT, previous);
        await this.storage.write(MAIN_SLOT, text);
      });
    return this.writing;
  }

  /** Main slot → backup slot → fresh game. Never throws. */
  async load(): Promise<{ state: GameState | null; source: 'main' | 'backup' | 'none'; warnings: string[]; recovered: boolean }> {
    const warnings: string[] = [];
    let recovered = false;
    for (const [slot, source] of [[MAIN_SLOT, 'main'], [BACKUP_SLOT, 'backup']] as const) {
      let text: string | null = null;
      try {
        text = await this.storage.read(slot);
      } catch (e) {
        warnings.push(`Could not read ${slot}: ${(e as Error).message}`);
      }
      if (!text) continue;
      const res = deserialize(text);
      if (res.ok && res.state) return { state: res.state, source, warnings: [...warnings, ...res.warnings], recovered };
      warnings.push(`${slot}: ${res.error}`);
      recovered = true;
    }
    return { state: null, source: 'none', warnings, recovered };
  }

  async wipe(): Promise<void> {
    await this.writing.catch(() => undefined);
    await this.storage.remove(MAIN_SLOT);
    await this.storage.remove(BACKUP_SLOT);
  }
}
