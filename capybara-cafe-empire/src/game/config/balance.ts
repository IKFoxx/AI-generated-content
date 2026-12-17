/**
 * Central balance configuration. Every tunable economy number lives here so the
 * economy simulator (scripts/simulate-economy.ts) and the game read the same values.
 */
export const BALANCE = {
  /** Fixed simulation step. Income never depends on render FPS. */
  simStepMs: 100,
  /** Gaps longer than this (tab hidden, laptop asleep) go through offline progress instead of fast-forward. */
  maxCatchUpMs: 30_000,

  offline: {
    capHours: 8,
    efficiency: 0.65,
    /** Gaps shorter than this are fast-forwarded by the simulation instead. */
    minSeconds: 30,
  },

  autosaveMs: 30_000,

  click: {
    baseCoins: 1,
    critMultiplier: 5,
    baseCritChance: 0.02,
    comboWindowMs: 900,
    comboMax: 50,
    comboBonusPerStep: 0.01,
    /** Auto-clicks earned through upgrades pay this fraction of a manual click (no crits/combos). */
    autoClickStrength: 0.5,
    /** Manual clicks above this rate per second are ignored (protects against macro spam / input floods). */
    maxClicksPerSecond: 25,
  },

  restaurant: {
    baseSpawnIntervalMs: 8_000,
    minSpawnIntervalMs: 1_400,
    maxQueue: 4,
    patienceWaitTableMs: 28_000,
    patienceFoodMs: 50_000,
    seatThinkMs: 2_000,
    eatMs: 5_500,
    payMs: 900,
    customerSpeed: 2.4,
    employeeSpeed: 2.7,
    ownerEfficiency: 0.7,
    /** Max tip as fraction of price at 100 satisfaction. Tips start above 60 satisfaction. */
    tipMaxFraction: 0.35,
    reputationPerOrder: 0.06,
    reputationLossOnWalkout: 0.2,
    spawnBonusPerStar: 0.05,
    /** Manual "help cook" tap in the restaurant view adds this many ms of cooking progress. */
    helpCookMs: 450,
    helpCookCooldownMs: 120,
  },

  staff: {
    xpPerTask: 10,
    xpForLevel: (level: number) => 40 + 30 * level,
    efficiencyPerLevel: 0.08,
    maxLevel: 20,
    trainCostFactor: 0.6,
    trainCostGrowth: 1.55,
    sleepyNapChancePerSec: 0.01,
    napDurationMs: 4_000,
  },

  levels: {
    /** Restaurant XP needed to go from level L to L+1. */
    xpForLevel: (level: number) => Math.round(40 * Math.pow(level, 1.75)),
  },

  prestige: {
    unlockRunCoins: 2e9,
    pointsDivisor: 2e8,
    incomeBonusPerPoint: 0.1,
  },

  events: {
    goldenCapybara: { firstAfterMs: 90_000, cooldownMinMs: 180_000, cooldownMaxMs: 360_000, durationMs: 13_000, rewardSecondsOfIncome: 45, minReward: 25, acornChance: 0.25 },
    lunchRush: { firstAfterMs: 420_000, cooldownMinMs: 480_000, cooldownMaxMs: 720_000, durationMs: 60_000, spawnMultiplier: 2.5, tipBonus: 0.2 },
  },
} as const;

export const SIM_STEP_MS = BALANCE.simStepMs;
