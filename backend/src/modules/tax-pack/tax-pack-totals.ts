import { addMoney } from '../../common/utils/money.util';

/** A total with a row that has no rate is unknown, never what the rated rows alone add up to. */
export const addConverted = (
  total: number | null,
  converted: number | null,
  currency: string,
): number | null =>
  total === null || converted === null ? null : addMoney(total, converted, currency);

/** Largest total first; the unknown ones last. */
export const byTotal = (a: { total: number | null }, b: { total: number | null }): number =>
  (b.total ?? Number.NEGATIVE_INFINITY) - (a.total ?? Number.NEGATIVE_INFINITY) || 0;
