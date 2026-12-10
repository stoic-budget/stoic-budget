import type { Habit, MissingRate } from '@/app/lib/contracts';

/** The rates behind a dash on any of these habits, each with the first day it is missing from. */
export const habitMissingRates = (habits: readonly Habit[]): MissingRate[] =>
  habits.flatMap(habit => habit.missing ?? []);
