/**
 * The figures an e-invoice states, the same for the CII and the UBL writer:
 * the VAT breakdown (BG-23) and the document totals (BG-22).
 */

import type { XRechnungCategory, XRechnungInput } from './xrechnung-writer';

export interface Breakdown {
  category: XRechnungCategory;
  rate: number;
  baseCents: number;
  taxCents: number;
  exemptionReason: string | null;
}

/** BG-23: one entry per category and rate, tax rounded once on the summed base (BR-CO-17). */
export function vatBreakdownOf(lines: XRechnungInput['lines']): Breakdown[] {
  const groups = new Map<string, Breakdown>();
  for (const line of lines) {
    const key = `${line.category}:${line.rate}`;
    const group = groups.get(key) ?? {
      category: line.category,
      rate: line.rate,
      baseCents: 0,
      taxCents: 0,
      exemptionReason: line.exemptionReason,
    };
    group.baseCents += Math.round(line.net * 100);
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    group.taxCents = group.category === 'S' ? Math.round((group.baseCents * group.rate) / 100) : 0;
  }
  return [...groups.values()];
}

/**
 * BG-22: the base, the tax and the total of the breakdown, and what is to be
 * paid. A tax-inclusive price no net reaches with its tax rounded once (9.99
 * at 19 %: 8.39 + 1.59) keeps the total the client was quoted; the cent goes
 * in as the rounding amount (BT-114), so the amount due is the stored total
 * (BR-CO-16: due = total − prepaid + rounding).
 */
export function documentTotals(input: XRechnungInput) {
  const breakdown = vatBreakdownOf(input.lines);
  const baseCents = breakdown.reduce((sum, group) => sum + group.baseCents, 0);
  const taxCents = breakdown.reduce((sum, group) => sum + group.taxCents, 0);
  const totalCents = baseCents + taxCents;
  const payableCents = input.payable == null ? totalCents : Math.round(input.payable * 100);
  return {
    breakdown,
    baseCents,
    taxCents,
    totalCents,
    roundingCents: payableCents - totalCents,
    payableCents,
  };
}
