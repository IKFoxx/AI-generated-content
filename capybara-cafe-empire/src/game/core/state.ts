/**
 * The single source of truth for game state. It is plain JSON-serialisable data:
 * no class instances, no functions, no Infinity/NaN. Systems mutate it; scenes only read it.
 */

export const SAVE_VERSION = 2;

export type View = 'clicker' | 'restaurant';

export interface Vec {
  x: number;
  y: number;
}

export type CustomerState =
  | 'entering'
  | 'waitingForTable'
  | 'walkingToSeat'
  | 'seated'
  | 'ordering'
  | 'waitingForFood'
  | 'eating'
  | 'paying'
  | 'leaving'
  | 'gone';

export type Mood = 'happy' | 'neutral' | 'unhappy';

export interface Customer {
  id: number;
  variant: number;
  state: CustomerState;
  pos: Vec;
  path: Vec[];
  seatId: number | null;
  orderId: number | null;
  /** ms spent in the current waiting phase (table or food) */
  waitedMs: number;
  /** ms spent in the current state */
  stateMs: number;
  /** total ms waited across the visit — drives satisfaction */
  totalWaitMs: number;
  satisfaction: number;
  mood: Mood;
  walkedOut: boolean;
}

export type OrderState = 'queued' | 'cooking' | 'ready' | 'delivering' | 'served' | 'paid' | 'cancelled';

export interface Order {
  id: number;
  customerId: number;
  recipeId: string;
  state: OrderState;
  chefId: number | null;
  waiterId: number | null;
  stationId: number | null;
  progressMs: number;
  cookMs: number;
  createdSimMs: number;
}

export type Role = 'owner' | 'chef' | 'waiter' | 'barista' | 'manager';
export type Personality = 'diligent' | 'sleepy' | 'speedy' | 'perfectionist' | 'friendly' | 'lucky' | 'dozing';

export type Task =
  | { kind: 'cook'; orderId: number; stationId: number; phase: 'toStation' | 'cooking' | 'toPass' }
  | { kind: 'deliver'; orderId: number; phase: 'toPass' | 'toTable' };

export type EmployeeActivity = 'idle' | 'walking' | 'cooking' | 'carrying' | 'napping' | 'managing';

export interface Employee {
  id: number;
  templateId: string;
  name: string;
  role: Role;
  personality: Personality;
  level: number;
  xp: number;
  pos: Vec;
  path: Vec[];
  activity: EmployeeActivity;
  task: Task | null;
  napMs: number;
  /** cooldown after a failed path search so we don't hammer A* */
  retryMs: number;
  tasksDone: number;
}

export interface ActiveEvent {
  instanceId: number;
  eventId: 'goldenCapybara' | 'lunchRush';
  startedSimMs: number;
  endsSimMs: number;
  claimed: boolean;
}

export interface Settings {
  master: number;
  music: number;
  sfx: number;
  muted: boolean;
  reducedMotion: boolean;
  highContrast: boolean;
  uiScale: number;
  splitView: boolean;
}

export interface GameState {
  version: number;
  meta: {
    createdAt: number;
    /** Wall-clock ms of the last moment the simulation was known to be running. Offline rewards start here. */
    lastSeenAt: number;
    lastOfflineClaimAt: number;
    saveCount: number;
  };
  rngState: number;
  time: { simMs: number };
  currencies: {
    coins: number;
    goldenAcorns: number;
    /** reputation points; Reputation Stars = floor(sqrt(points)) */
    reputation: number;
  };
  click: {
    lastClickWallMs: number;
    combo: number;
    clicksThisSecond: number;
    clickSecondStartWallMs: number;
    autoClickCarry: number;
  };
  upgrades: {
    click: Record<string, number>;
    restaurant: Record<string, number>;
  };
  recipes: { unlocked: string[] };
  restaurant: {
    locationId: string;
    level: number;
    xp: number;
    nextId: number;
    spawnTimerMs: number;
    customers: Customer[];
    orders: Order[];
    employees: Employee[];
    seatReservations: Record<string, number>;
    stationReservations: Record<string, number>;
    helpCooldownMs: number;
    wageDebtCarry: number;
  };
  events: {
    nextGoldenAtSimMs: number;
    nextLunchRushAtSimMs: number;
    active: ActiveEvent[];
    nextInstanceId: number;
  };
  achievements: { unlocked: string[] };
  prestige: { legacyPoints: number; timesPrestiged: number; runCoins: number };
  tutorial: { step: number; skipped: boolean; done: boolean };
  stats: {
    lifetimeCoins: number;
    clickCoins: number;
    autoClickCoins: number;
    restaurantRevenue: number;
    tipsEarned: number;
    eventCoins: number;
    offlineCoins: number;
    wagesPaid: number;
    coinsSpent: number;
    totalClicks: number;
    critClicks: number;
    bestCombo: number;
    ordersPaid: number;
    customersServed: number;
    customersLost: number;
    goldenCapybarasCaught: number;
    staffHired: number;
    playTimeMs: number;
    /** Exponential moving average of actual restaurant net income per second; used for offline rewards. */
    restaurantNetPerSecEma: number;
  };
  ui: { view: View };
  settings: Settings;
}

export const STARTER_RECIPES = ['lemonade'];

export function createInitialState(nowWall: number, seed = (nowWall ^ 0x9e3779b9) >>> 0): GameState {
  return {
    version: SAVE_VERSION,
    meta: { createdAt: nowWall, lastSeenAt: nowWall, lastOfflineClaimAt: 0, saveCount: 0 },
    rngState: seed | 0,
    time: { simMs: 0 },
    currencies: { coins: 0, goldenAcorns: 0, reputation: 0 },
    click: { lastClickWallMs: 0, combo: 0, clicksThisSecond: 0, clickSecondStartWallMs: 0, autoClickCarry: 0 },
    upgrades: { click: {}, restaurant: {} },
    recipes: { unlocked: [...STARTER_RECIPES] },
    restaurant: {
      locationId: 'riverside',
      level: 1,
      xp: 0,
      nextId: 1,
      spawnTimerMs: 3_000,
      customers: [],
      orders: [],
      employees: [],
      seatReservations: {},
      stationReservations: {},
      helpCooldownMs: 0,
      wageDebtCarry: 0,
    },
    events: { nextGoldenAtSimMs: 90_000, nextLunchRushAtSimMs: 420_000, active: [], nextInstanceId: 1 },
    achievements: { unlocked: [] },
    prestige: { legacyPoints: 0, timesPrestiged: 0, runCoins: 0 },
    tutorial: { step: 0, skipped: false, done: false },
    stats: {
      lifetimeCoins: 0,
      clickCoins: 0,
      autoClickCoins: 0,
      restaurantRevenue: 0,
      tipsEarned: 0,
      eventCoins: 0,
      offlineCoins: 0,
      wagesPaid: 0,
      coinsSpent: 0,
      totalClicks: 0,
      critClicks: 0,
      bestCombo: 0,
      ordersPaid: 0,
      customersServed: 0,
      customersLost: 0,
      goldenCapybarasCaught: 0,
      staffHired: 0,
      playTimeMs: 0,
      restaurantNetPerSecEma: 0,
    },
    ui: { view: 'clicker' },
    settings: {
      master: 0.8,
      music: 0.5,
      sfx: 0.8,
      muted: false,
      reducedMotion: false,
      highContrast: false,
      uiScale: 1,
      splitView: false,
    },
  };
}

/** Stars grow with the square root of reputation points: 1★ = 1 pt, 5★ = 25 pts, 10★ = 100 pts. */
export function reputationStars(state: GameState): number {
  return Math.floor(Math.sqrt(Math.max(0, state.currencies.reputation)));
}

/** Reputation points needed for the next star. */
export function reputationForNextStar(state: GameState): number {
  const next = reputationStars(state) + 1;
  return next * next;
}
