import { convertWith, normalizeCurrency } from '../../goals/goal-money.util';

/** A figure an insight needs is in a currency with no exchange rate. */
export class UnratedRowsError extends Error {
  constructor(readonly currency: string) {
    super(`No exchange rate for ${currency}`);
  }
}

/** The insights of an analyzer that met such a figure: none, rather than a wrong number. */
export const skipWhenUnrated = <T>(run: Promise<T[]>): Promise<T[]> =>
  run.catch(error => {
    if (error instanceof UnratedRowsError) return [];
    throw error;
  });

/** `convert`, or null for a row in a currency with no rate. */
export function convertOrNull<T>(
  convert: (row: T, amount: string | number) => number,
  row: T,
  amount: string | number,
): number | null {
  try {
    return convert(row, amount);
  } catch (error) {
    if (error instanceof UnratedRowsError) return null;
    throw error;
  }
}

/** The one insight of a signal that met such a figure: none. */
export const nullWhenUnrated = <T>(run: Promise<T | null>): Promise<T | null> =>
  run.catch(error => {
    if (error instanceof UnratedRowsError) return null;
    throw error;
  });

/** `convertWith`, but a currency with no rate throws `UnratedRowsError` instead of counting as 0. */
export function convertStrict(
  rates: Map<string, number>,
  amount: string | number | null | undefined,
  from: string,
): number {
  if (!rates.has(normalizeCurrency(from)) && Math.abs(Number(amount ?? 0)) > 1e-9) {
    throw new UnratedRowsError(from);
  }
  return convertWith(rates, amount, from);
}
