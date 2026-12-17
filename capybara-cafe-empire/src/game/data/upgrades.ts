import type { GameState } from '../core/state';
import { reputationStars } from '../core/state';

export interface UnlockCheck {
  ok: boolean;
  reason: string;
}

export interface UpgradeDef {
  id: string;
  name: string;
  description: string;
  baseCost: number;
  growth: number;
  maxLevel: number;
  icon: string;
  unlock: (s: GameState) => UnlockCheck;
  /** human-readable effect at a given total level, e.g. "+3 coins per click" */
  effect: (level: number) => string;
}

const always = (): UnlockCheck => ({ ok: true, reason: '' });

/* ---------------------------------------------------------------- click upgrades (6 of 25 planned) */
export const CLICK_UPGRADES: UpgradeDef[] = [
  {
    id: 'better-paws',
    name: 'Better Paws',
    description: 'Stronger, fluffier paws. Each level adds +1 base coin per click.',
    baseCost: 20,
    growth: 1.24,
    maxLevel: 200,
    icon: '🐾',
    unlock: always,
    effect: (l) => `+${l} base coins per click`,
  },
  {
    id: 'golden-whiskers',
    name: 'Golden Whiskers',
    description: 'Shiny whiskers attract shiny coins. +15% click power per level.',
    baseCost: 300,
    growth: 2.05,
    maxLevel: 100,
    icon: '✨',
    unlock: (s) => ({ ok: (s.upgrades.click['better-paws'] ?? 0) >= 3, reason: 'Requires Better Paws level 3' }),
    effect: (l) => `+${l * 15}% click power`,
  },
  {
    id: 'lucky-capybara',
    name: 'Lucky Capybara',
    description: 'A four-leaf clover tucked behind one ear. +2% critical click chance per level (crits pay ×5).',
    baseCost: 300,
    growth: 1.6,
    maxLevel: 20,
    icon: '🍀',
    unlock: (s) => ({ ok: s.restaurant.level >= 2, reason: 'Requires restaurant level 2' }),
    effect: (l) => `${2 + l * 2}% critical chance`,
  },
  {
    id: 'double-tap',
    name: 'Double Tap',
    description: 'Your capybara learns to tap itself. +0.5 automatic clicks per second per level (at half strength).',
    baseCost: 500,
    growth: 1.35,
    maxLevel: 100,
    icon: '⏱️',
    unlock: (s) => ({ ok: s.stats.ordersPaid >= 15, reason: 'Requires 15 paid restaurant orders' }),
    effect: (l) => `${(l * 0.5).toFixed(1)} auto-clicks per second`,
  },
  {
    id: 'happy-capybara',
    name: 'Happy Capybara',
    description: 'Happy guests make a happy capybara. +2% click power per Reputation Star (up to 50★), per level.',
    baseCost: 800,
    growth: 1.7,
    maxLevel: 25,
    icon: '😊',
    unlock: (s) => ({ ok: reputationStars(s) >= 1, reason: 'Requires 1 Reputation Star' }),
    effect: (l) => `+${l * 2}% click power per ★`,
  },
  {
    id: 'spa-day',
    name: 'Spa Day',
    description: 'A relaxing soak keeps the rhythm going. Combo window +150 ms per level.',
    baseCost: 1_500,
    growth: 2.2,
    maxLevel: 4,
    icon: '♨️',
    unlock: (s) => ({ ok: s.stats.bestCombo >= 20, reason: 'Reach a 20× combo' }),
    effect: (l) => `+${l * 150} ms combo window`,
  },
];

/* ---------------------------------------------------------------- restaurant upgrades (9 of 40 planned) */
export const MAX_TABLES = 6;

export const RESTAURANT_UPGRADES: UpgradeDef[] = [
  {
    id: 'extra-table',
    name: 'Extra Table',
    description: 'Adds a table with two chairs. More seats means more guests at once.',
    baseCost: 500,
    growth: 2.5,
    maxLevel: MAX_TABLES - 1,
    icon: '🪑',
    unlock: always,
    effect: (l) => `${l + 1} tables, ${(l + 1) * 2} seats`,
  },
  {
    id: 'oven',
    name: 'Oven',
    description: 'A cosy brick oven. Required for bakery and hot dishes; each extra oven cooks another dish in parallel.',
    baseCost: 2_500,
    growth: 6,
    maxLevel: 3,
    icon: '🔥',
    unlock: always,
    effect: (l) => `${l} oven${l === 1 ? '' : 's'}`,
  },
  {
    id: 'drinks-counter',
    name: 'Second Drinks Counter',
    description: 'Another counter for lemonade, coffee and lattes, so two drinks can be made at once.',
    baseCost: 3_000,
    growth: 1,
    maxLevel: 1,
    icon: '🥤',
    unlock: (s) => ({ ok: s.recipes.unlocked.includes('coffee'), reason: 'Unlock Coffee first' }),
    effect: (l) => `${l + 1} drinks counters`,
  },
  {
    id: 'cozy-cushions',
    name: 'Cozy Cushions',
    description: 'Soft cushions on every chair. +6 comfort (satisfaction) per level.',
    baseCost: 200,
    growth: 1.9,
    maxLevel: 5,
    icon: '🛋️',
    unlock: always,
    effect: (l) => `+${l * 6} comfort`,
  },
  {
    id: 'potted-plants',
    name: 'Potted Plants',
    description: 'Monstera, ferns and a tiny lemon tree. +4 decor (satisfaction) per level.',
    baseCost: 150,
    growth: 1.8,
    maxLevel: 5,
    icon: '🪴',
    unlock: always,
    effect: (l) => `+${l * 4} decor`,
  },
  {
    id: 'fresh-ingredients',
    name: 'Fresh Ingredients',
    description: 'Market-fresh produce. +8% dish price and +3 quality per level.',
    baseCost: 450,
    growth: 1.75,
    maxLevel: 15,
    icon: '🧺',
    unlock: (s) => ({ ok: s.restaurant.level >= 2, reason: 'Requires restaurant level 2' }),
    effect: (l) => `+${l * 8}% price, +${l * 3} quality`,
  },
  {
    id: 'marketing-flyers',
    name: 'Marketing Flyers',
    description: 'Hand-drawn flyers around the river. +15% customer arrival rate per level.',
    baseCost: 250,
    growth: 1.65,
    maxLevel: 12,
    icon: '📜',
    unlock: always,
    effect: (l) => `+${l * 15}% arrivals`,
  },
  {
    id: 'service-bell',
    name: 'Service Bell',
    description: 'Ding! Staff move and work 8% faster per level.',
    baseCost: 600,
    growth: 1.7,
    maxLevel: 10,
    icon: '🛎️',
    unlock: (s) => ({ ok: s.restaurant.employees.length >= 1, reason: 'Hire your first employee' }),
    effect: (l) => `+${l * 8}% staff speed`,
  },
  {
    id: 'fairy-lights',
    name: 'Fairy Lights',
    description: 'Warm string lights. +5 decor and +4% tips per level.',
    baseCost: 3_000,
    growth: 2.6,
    maxLevel: 3,
    icon: '💡',
    unlock: (s) => ({ ok: s.restaurant.level >= 3, reason: 'Requires restaurant level 3' }),
    effect: (l) => `+${l * 5} decor, +${l * 4}% tips`,
  },
];

export const CLICK_UPGRADE_BY_ID = Object.fromEntries(CLICK_UPGRADES.map((u) => [u.id, u]));
export const RESTAURANT_UPGRADE_BY_ID = Object.fromEntries(RESTAURANT_UPGRADES.map((u) => [u.id, u]));
