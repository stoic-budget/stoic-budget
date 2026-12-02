/**
 * The habits offered in one click, with their icons (Lucide). Names come from
 * the `habitsPage.presets` dictionary; once made, a habit is the person's own
 * and keeps the name and icon they gave it.
 */
export const HABIT_PRESETS = [
  { key: 'smoking', icon: 'lucide:cigarette' },
  { key: 'alcohol', icon: 'lucide:wine' },
  { key: 'gambling', icon: 'lucide:dices' },
  { key: 'lottery', icon: 'lucide:ticket' },
  { key: 'coffeeToGo', icon: 'lucide:coffee' },
  { key: 'fastFood', icon: 'lucide:hamburger' },
  { key: 'foodDelivery', icon: 'lucide:bike' },
  { key: 'sweets', icon: 'lucide:candy' },
  { key: 'energyDrinks', icon: 'lucide:zap' },
  { key: 'taxi', icon: 'lucide:car-taxi-front' },
  { key: 'onlineShopping', icon: 'lucide:shopping-bag' },
  { key: 'inGamePurchases', icon: 'lucide:gamepad-2' },
] as const;

export type HabitPresetKey = (typeof HABIT_PRESETS)[number]['key'];
