import type { Habit } from '@/app/lib/contracts';

/** The currencies with no rate behind a dash on any of these habits, each once, sorted. */
export function habitCurrenciesWithoutRate(habits: readonly Habit[]): string[] {
  return [
    ...new Set(habits.flatMap(habit => (habit.missing ?? []).map(gap => gap.currency))),
  ].sort();
}
