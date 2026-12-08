/**
 * An unknown figure: a total over money where some row has no exchange rate.
 * It is neither zero nor an error. Whatever reads it (arithmetic, a comparison,
 * an IF condition, a function argument) is unknown itself, so the error thrown
 * here travels up past every operator and no branch is taken on a guess.
 * Empty cells and real zeros are not unknown and behave as before.
 */
export class UnknownValueError extends Error {
  constructor() {
    super('Unknown value');
    this.name = 'UnknownValueError';
  }
}

/** Marks a cached total as unknown (null stays "no values"). */
export const UNKNOWN = Symbol('unknown');

/** IFERROR: the fallback covers an error, never an unknown figure. */
export function orElse<T>(primary: () => T, fallback: () => T): T {
  try {
    return primary();
  } catch (error) {
    if (error instanceof UnknownValueError) throw error;
    return fallback();
  }
}

/** The message of a failed formula; an unknown figure is not a failure and has none. */
export const errorText = (error: unknown): string | null =>
  error instanceof UnknownValueError
    ? null
    : error instanceof Error
      ? error.message
      : 'Invalid formula';

/**
 * A row whose unknown cells throw when a formula reads them: a read the formula
 * never makes (the branch IF skips) stays harmless.
 */
export function guardUnknownCells(
  row: Record<string, unknown>,
  isUnknown: (key: string) => boolean,
  onRead: () => never,
): Record<string, unknown> {
  return new Proxy(row, {
    get: (target, key) =>
      typeof key === 'string' && isUnknown(key) ? onRead() : Reflect.get(target, key),
  });
}
