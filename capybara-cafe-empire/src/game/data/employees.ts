import type { Personality, Role } from '../core/state';
import type { GameState } from '../core/state';
import type { UnlockCheck } from './upgrades';

export interface EmployeeTemplate {
  id: string;
  name: string;
  role: Role;
  personality: Personality;
  /** base efficiency multiplier on work speed */
  efficiency: number;
  /** movement speed multiplier */
  speed: number;
  hireCost: number;
  /** operating cost in coins per minute */
  wagePerMinute: number;
  /** generic templates can be hired more than once (names are generated) */
  repeatable: boolean;
  maxCount: number;
  look: 'chef' | 'waiter' | 'barista' | 'manager' | 'owner';
  blurb: string;
  unlock: (s: GameState) => UnlockCheck;
}

const always = (): UnlockCheck => ({ ok: true, reason: '' });

export const EMPLOYEE_TEMPLATES: EmployeeTemplate[] = [
  {
    id: 'owner', name: 'You (Owner)', role: 'owner', personality: 'diligent', efficiency: 1, speed: 0.9,
    hireCost: 0, wagePerMinute: 0, repeatable: false, maxCount: 1, look: 'owner',
    blurb: 'Cooks and serves, but slowly — you are also busy being clicked.', unlock: always,
  },
  {
    id: 'bram', name: 'Bram', role: 'chef', personality: 'sleepy', efficiency: 1.15, speed: 0.9,
    hireCost: 1_200, wagePerMinute: 3, repeatable: false, maxCount: 1, look: 'chef',
    blurb: 'Bram the sleepy chef. Excellent cook, occasionally naps next to the oven.', unlock: always,
  },
  {
    id: 'kees', name: 'Kees', role: 'waiter', personality: 'speedy', efficiency: 1, speed: 1.45,
    hireCost: 2_500, wagePerMinute: 4, repeatable: false, maxCount: 1, look: 'waiter',
    blurb: 'Kees the speedy waiter. Has never once walked slowly.',
    unlock: (s) => ({ ok: s.restaurant.employees.some((e) => e.templateId === 'bram'), reason: 'Hire Bram first' }),
  },
  {
    id: 'pip', name: 'Pip', role: 'barista', personality: 'friendly', efficiency: 1.3, speed: 1.05,
    hireCost: 6_000, wagePerMinute: 8, repeatable: false, maxCount: 1, look: 'barista',
    blurb: 'Pip the cheerful barista. Only makes drinks, makes them fast, and guests love her (+5 satisfaction on drinks).',
    unlock: (s) => ({ ok: s.recipes.unlocked.includes('coffee'), reason: 'Unlock Coffee first' }),
  },
  {
    id: 'henk', name: 'Henk', role: 'manager', personality: 'dozing', efficiency: 1, speed: 0.8,
    hireCost: 120_000, wagePerMinute: 30, repeatable: false, maxCount: 1, look: 'manager',
    blurb: 'Henk the dozing manager. While awake, all staff work 15% faster. Often not awake.',
    unlock: (s) => ({ ok: s.restaurant.level >= 8, reason: 'Requires restaurant level 8' }),
  },
  {
    id: 'trainee-chef', name: 'Trainee Chef', role: 'chef', personality: 'diligent', efficiency: 0.9, speed: 1,
    hireCost: 15_000, wagePerMinute: 10, repeatable: true, maxCount: 3, look: 'chef',
    blurb: 'An eager young chef. Personality varies.',
    unlock: (s) => ({ ok: s.restaurant.level >= 5, reason: 'Requires restaurant level 5' }),
  },
  {
    id: 'trainee-waiter', name: 'Trainee Waiter', role: 'waiter', personality: 'diligent', efficiency: 1, speed: 1.1,
    hireCost: 12_000, wagePerMinute: 8, repeatable: true, maxCount: 3, look: 'waiter',
    blurb: 'Carries trays with great concentration. Personality varies.',
    unlock: (s) => ({ ok: s.restaurant.level >= 5, reason: 'Requires restaurant level 5' }),
  },
];

export const EMPLOYEE_TEMPLATE_BY_ID: Record<string, EmployeeTemplate> = Object.fromEntries(
  EMPLOYEE_TEMPLATES.map((t) => [t.id, t]),
);

export const GENERATED_NAMES = ['Joop', 'Fenna', 'Sanne', 'Wim', 'Lotte', 'Gijs', 'Noor', 'Tess', 'Daan', 'Mila', 'Floor', 'Bas'];
export const GENERATED_PERSONALITIES: Personality[] = ['diligent', 'speedy', 'perfectionist', 'friendly', 'lucky', 'sleepy'];

export const PERSONALITY_INFO: Record<Personality, string> = {
  diligent: 'Steady and reliable.',
  sleepy: 'Takes short naps when idle.',
  speedy: 'Walks very fast.',
  perfectionist: 'Works 10% slower, guests +6 satisfaction.',
  friendly: 'Guests +5 satisfaction.',
  lucky: '10% chance of a double tip.',
  dozing: 'Dozes off regularly; no bonus while asleep.',
};
