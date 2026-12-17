export type StationType = 'drinks' | 'oven';
export type RecipeCategory = 'drink' | 'bakery' | 'breakfast' | 'soup' | 'dessert';

export interface RecipeDef {
  id: string;
  name: string;
  category: RecipeCategory;
  station: StationType;
  ingredients: string[];
  prepMs: number;
  salePrice: number;
  xp: number;
  /** relative order weight among unlocked recipes */
  popularity: number;
  unlockLevel: number;
  unlockCost: number;
  /** base satisfaction contribution of the dish (0–15) */
  quality: number;
  /** texture key of the generated icon */
  asset: string;
}

/** Vertical-slice recipe list (8 of the 40 planned for full release). */
export const RECIPES: RecipeDef[] = [
  { id: 'lemonade', name: 'Lemonade', category: 'drink', station: 'drinks', ingredients: ['lemon', 'water', 'honey'], prepMs: 3_000, salePrice: 8, xp: 2, popularity: 5, unlockLevel: 1, unlockCost: 0, quality: 4, asset: 'icon-lemonade' },
  { id: 'coffee', name: 'Coffee', category: 'drink', station: 'drinks', ingredients: ['coffee beans', 'water'], prepMs: 4_000, salePrice: 11, xp: 3, popularity: 6, unlockLevel: 1, unlockCost: 900, quality: 6, asset: 'icon-coffee' },
  { id: 'berry-muffin', name: 'Berry Muffin', category: 'bakery', station: 'oven', ingredients: ['flour', 'berries', 'butter', 'sugar'], prepMs: 6_500, salePrice: 22, xp: 5, popularity: 5, unlockLevel: 3, unlockCost: 5_000, quality: 8, asset: 'icon-muffin' },
  { id: 'pancakes', name: 'Fluffy Pancakes', category: 'breakfast', station: 'oven', ingredients: ['flour', 'milk', 'eggs', 'maple syrup'], prepMs: 8_000, salePrice: 42, xp: 8, popularity: 5, unlockLevel: 4, unlockCost: 15_000, quality: 9, asset: 'icon-pancakes' },
  { id: 'tomato-soup', name: 'Tomato Soup', category: 'soup', station: 'oven', ingredients: ['tomatoes', 'basil', 'cream'], prepMs: 9_000, salePrice: 70, xp: 11, popularity: 4, unlockLevel: 5, unlockCost: 40_000, quality: 10, asset: 'icon-soup' },
  { id: 'matcha-latte', name: 'Matcha Latte', category: 'drink', station: 'drinks', ingredients: ['matcha', 'oat milk'], prepMs: 5_000, salePrice: 55, xp: 9, popularity: 6, unlockLevel: 7, unlockCost: 150_000, quality: 10, asset: 'icon-matcha' },
  { id: 'waffles', name: 'Golden Waffles', category: 'breakfast', station: 'oven', ingredients: ['flour', 'eggs', 'butter', 'cream'], prepMs: 10_000, salePrice: 140, xp: 16, popularity: 5, unlockLevel: 9, unlockCost: 600_000, quality: 12, asset: 'icon-waffle' },
  { id: 'carrot-cake', name: 'Riverside Carrot Cake', category: 'dessert', station: 'oven', ingredients: ['carrots', 'walnuts', 'cream cheese'], prepMs: 12_000, salePrice: 320, xp: 25, popularity: 4, unlockLevel: 12, unlockCost: 3_000_000, quality: 14, asset: 'icon-cake' },
];

export const RECIPE_BY_ID: Record<string, RecipeDef> = Object.fromEntries(RECIPES.map((r) => [r.id, r]));
