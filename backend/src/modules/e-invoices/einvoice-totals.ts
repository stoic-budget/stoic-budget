/**
 * The figures an e-invoice states, the same for the CII and the UBL writer:
 * the VAT breakdown (BG-23) and the document totals (BG-22).
 */

import { cents } from './einvoice-format';
import type { XRechnungCategory, XRechnungInput } from './xrechnung-writer';

export interface Breakdown {
  category: XRechnungCategory;
  rate: number;
  baseCents: number;
  taxCents: number;
  exemptionReason: string | null;
  /** How many lines the entry adds up. */
  lines: number;
}

/**
 * BG-23: one entry per category and rate. Its tax is the VAT the stored lines
 * carry, so the XML states what the PDF and the books do; without it, the
 * summed base times the rate, rounded once (BR-CO-17). The two differ by a cent
 * at most where a tax-inclusive total no rounded net reaches (9.99 at 19 %:
 * 8.39 + 1.60), within the cent BR-CO-17 tolerates.
 */
export function vatBreakdownOf(lines: XRechnungInput['lines']): Breakdown[] {
  const groups = new Map<string, Breakdown & { stated: number | null }>();
  for (const line of lines) {
    const key = `${line.category}:${line.rate}`;
    const group = groups.get(key) ?? {
      category: line.category,
      rate: line.rate,
      baseCents: 0,
      taxCents: 0,
      exemptionReason: line.exemptionReason,
      lines: 0,
      stated: 0,
    };
    group.baseCents += cents(line.net);
    group.lines += 1;
    group.stated =
      group.stated === null || line.tax === undefined ? null : group.stated + cents(line.tax);
    groups.set(key, group);
  }
  return [...groups.values()].map(({ stated, ...group }) => ({
    ...group,
    taxCents:
      group.category !== 'S' ? 0 : (stated ?? Math.round((group.baseCents * group.rate) / 100)),
  }));
}

/**
 * BG-22: the base, the tax and the total of the breakdown, and what is to be
 * paid: the stored total. A cent the breakdown does not reach goes in as the
 * rounding amount (BT-114; BR-CO-16: due = total − prepaid + rounding).
 */
export function documentTotals(input: XRechnungInput) {
  const breakdown = vatBreakdownOf(input.lines);
  const baseCents = breakdown.reduce((sum, group) => sum + group.baseCents, 0);
  const taxCents = breakdown.reduce((sum, group) => sum + group.taxCents, 0);
  const totalCents = baseCents + taxCents;
  const payableCents = input.payable == null ? totalCents : cents(input.payable);
  return {
    breakdown,
    baseCents,
    taxCents,
    totalCents,
    roundingCents: payableCents - totalCents,
    payableCents,
  };
}

/**
 * Whether the figures are off by more than rounding can explain: more than a
 * cent per line between a rate's VAT and its base times the rate, or between
 * the stored total and the lines. A tax rate edited after the invoice was
 * issued does that; the rounding amount must not hide it.
 */
export function totalsOff(input: XRechnungInput): boolean {
  const { breakdown, roundingCents } = documentTotals(input);
  const taxOff = breakdown.some(
    group =>
      group.category === 'S' &&
      Math.abs(group.taxCents - Math.round((group.baseCents * group.rate) / 100)) > group.lines,
  );
  return taxOff || Math.abs(roundingCents) > input.lines.length;
}
