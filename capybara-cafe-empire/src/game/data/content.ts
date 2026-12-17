import type { GameState } from '../core/state';
import { reputationStars } from '../core/state';

/* ---------------------------------------------------------------- achievements (15 of 50 planned) */
export interface AchievementDef {
  id: string;
  name: string;
  description: string;
  category: 'clicking' | 'money' | 'service' | 'staff' | 'exploration' | 'prestige';
  acorns: number;
  check: (s: GameState) => boolean;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first-click', name: 'Boop!', description: 'Click the capybara for the first time.', category: 'clicking', acorns: 1, check: (s) => s.stats.totalClicks >= 1 },
  { id: 'clicks-500', name: 'Dedicated Booper', description: 'Click 500 times.', category: 'clicking', acorns: 2, check: (s) => s.stats.totalClicks >= 500 },
  { id: 'clicks-5000', name: 'Paw Workout', description: 'Click 5,000 times.', category: 'clicking', acorns: 5, check: (s) => s.stats.totalClicks >= 5_000 },
  { id: 'combo-25', name: 'In The Zone', description: 'Reach a 25× combo.', category: 'clicking', acorns: 2, check: (s) => s.stats.bestCombo >= 25 },
  { id: 'crit-50', name: 'Lucky Streak', description: 'Land 50 critical clicks.', category: 'clicking', acorns: 3, check: (s) => s.stats.critClicks >= 50 },
  { id: 'coins-1k', name: 'Piggy Bank', description: 'Earn 1,000 coins in total.', category: 'money', acorns: 1, check: (s) => s.stats.lifetimeCoins >= 1_000 },
  { id: 'coins-100k', name: 'Café Capital', description: 'Earn 100,000 coins in total.', category: 'money', acorns: 3, check: (s) => s.stats.lifetimeCoins >= 1e5 },
  { id: 'coins-10m', name: 'Capybara Tycoon', description: 'Earn 10 million coins in total.', category: 'money', acorns: 8, check: (s) => s.stats.lifetimeCoins >= 1e7 },
  { id: 'first-order', name: 'Open For Business', description: 'Get paid for your first order.', category: 'service', acorns: 1, check: (s) => s.stats.ordersPaid >= 1 },
  { id: 'orders-100', name: 'Regulars', description: 'Get paid for 100 orders.', category: 'service', acorns: 3, check: (s) => s.stats.ordersPaid >= 100 },
  { id: 'stars-5', name: 'Five Stars', description: 'Earn 5 Reputation Stars.', category: 'service', acorns: 4, check: (s) => reputationStars(s) >= 5 },
  { id: 'first-hire', name: 'Team Player', description: 'Hire your first employee.', category: 'staff', acorns: 1, check: (s) => s.stats.staffHired >= 1 },
  { id: 'full-team', name: 'The Gang Is Here', description: 'Employ Bram, Kees, Pip and Henk at once.', category: 'staff', acorns: 5, check: (s) => ['bram', 'kees', 'pip', 'henk'].every((t) => s.restaurant.employees.some((e) => e.templateId === t)) },
  { id: 'golden-visit', name: 'Golden Guest', description: 'Catch a Golden Capybara.', category: 'exploration', acorns: 2, check: (s) => s.stats.goldenCapybarasCaught >= 1 },
  { id: 'first-prestige', name: 'A New Legacy', description: 'Prestige for the first time.', category: 'prestige', acorns: 10, check: (s) => s.prestige.timesPrestiged >= 1 },
];

/* ---------------------------------------------------------------- locations (1 of 8 playable in this slice) */
export interface LocationDef {
  id: string;
  name: string;
  theme: string;
  modifier: string;
  unlockText: string;
  playable: boolean;
}

export const LOCATIONS: LocationDef[] = [
  { id: 'riverside', name: 'Riverside Café', theme: 'Willow trees, reeds and a lazy river.', modifier: 'Balanced starter café.', unlockText: 'Starting location', playable: true },
  { id: 'forest-bakery', name: 'Forest Bakery', theme: 'Mossy beams, mushroom lamps, a giant oven.', modifier: 'Bakery dishes +25% price.', unlockText: '10 Reputation Stars + 250K coins', playable: false },
  { id: 'tropical-juice-bar', name: 'Tropical Juice Bar', theme: 'Palm leaves, surf boards, fruit stands.', modifier: 'Drinks cook 30% faster.', unlockText: '20 Reputation Stars', playable: false },
  { id: 'mountain-tea-house', name: 'Mountain Tea House', theme: 'Paper lanterns and a misty valley view.', modifier: 'Customers are more patient.', unlockText: '35 Reputation Stars', playable: false },
  { id: 'city-bistro', name: 'City Capybara Bistro', theme: 'Brick walls, neon sign, busy street.', modifier: 'Double arrivals, lower patience.', unlockText: '50 Reputation Stars', playable: false },
  { id: 'sakura-garden', name: 'Sakura Garden Restaurant', theme: 'Blossom petals over a koi pond.', modifier: 'Decor counts double.', unlockText: '70 Reputation Stars', playable: false },
  { id: 'royal-palace', name: 'Royal Capybara Palace', theme: 'Velvet, chandeliers, tiny crowns.', modifier: 'Huge tips, picky guests.', unlockText: '1 Capybara Legacy prestige', playable: false },
  { id: 'moonlight-cafe', name: 'Moonlight Café', theme: 'A night café under the stars.', modifier: 'Open only at night; mystery guests.', unlockText: '3 Capybara Legacy prestiges', playable: false },
];

/* ---------------------------------------------------------------- customers: 5 fur colours × 4 accessories = 20 variations */
export const FUR_COLORS = [0xa86b3c, 0x8a5a33, 0xc48a55, 0x6e4a2e, 0xd2a679] as const;
export const ACCESSORIES = ['none', 'beret', 'scarf', 'glasses'] as const;
export const CUSTOMER_VARIANTS = FUR_COLORS.length * ACCESSORIES.length;

export function variantParts(variant: number): { fur: number; furIndex: number; accessory: (typeof ACCESSORIES)[number] } {
  const v = ((variant % CUSTOMER_VARIANTS) + CUSTOMER_VARIANTS) % CUSTOMER_VARIANTS;
  const furIndex = v % FUR_COLORS.length;
  return { fur: FUR_COLORS[furIndex], furIndex, accessory: ACCESSORIES[Math.floor(v / FUR_COLORS.length)] };
}
