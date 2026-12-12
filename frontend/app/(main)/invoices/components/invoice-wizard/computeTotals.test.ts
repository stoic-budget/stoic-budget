import { describe, expect, it } from 'vitest';
import { computeTotals, type TaxRateOption } from './useInvoiceForm';

const STANDARD: TaxRateOption = { id: 'standard', name: 'Standard 19%', rate: 19 };
const REVERSE: TaxRateOption = { id: 'reverse', name: 'Reverse charge 19%', rate: 19, isReverseCharge: true };
const line = (unitPrice: number, taxRateId: string) => ({
  description: 'ACME Consulting',
  quantity: 1,
  unitPrice,
  taxRateId,
});

describe('invoice totals in the wizard (#684)', () => {
  it('charges no VAT on a reverse-charge rate', () => {
    expect(computeTotals([line(100, 'reverse')], [STANDARD, REVERSE], false)).toEqual({
      subtotal: 100,
      taxTotal: 0,
      total: 100,
    });
  });

  it('rounds the tax of each rate once, on the summed lines, as the server stores it', () => {
    // 3 × 12.35 at 19 %: 7.04 of tax on 37.05, not 3 × 2.35 = 7.05.
    const lines = [line(12.35, 'standard'), line(12.35, 'standard'), line(12.35, 'standard')];
    expect(computeTotals(lines, [STANDARD], false)).toEqual({
      subtotal: 37.05,
      taxTotal: 7.04,
      total: 44.09,
    });
  });

  it('keeps a tax-inclusive total, with its tax rounded once where a net reaches it', () => {
    // 3 × 10.00 including 19 %: 25.21 + 4.79, not 3 × (8.40 + 1.60).
    const lines = [line(10, 'standard'), line(10, 'standard'), line(10, 'standard')];
    expect(computeTotals(lines, [STANDARD], true)).toEqual({ subtotal: 25.21, taxTotal: 4.79, total: 30 });
    // 9.99 including 19 %: no net reaches it once rounded, so the line's own split stays.
    expect(computeTotals([line(9.99, 'standard')], [STANDARD], true)).toEqual({
      subtotal: 8.39,
      taxTotal: 1.6,
      total: 9.99,
    });
  });

  it('rounds a half cent the way the server does', () => {
    expect(computeTotals([line(42.5, 'standard')], [STANDARD], false)).toEqual({
      subtotal: 42.5,
      taxTotal: 8.08,
      total: 50.58,
    });
    const twenty: TaxRateOption = { id: 'twenty', name: 'Standard 20%', rate: 20 };
    // Tax-inclusive: the tax is extracted and the net is what is left.
    expect(computeTotals([line(0.57, 'twenty')], [twenty], true)).toEqual({
      subtotal: 0.47,
      taxTotal: 0.1,
      total: 0.57,
    });
  });

  it('is no total, not a crash, for a figure the core refuses', () => {
    expect(computeTotals([line(1e20, 'standard')], [STANDARD], false).total).toBeNaN();
  });

  it('refunds: a half cent of tax on a negative line rounds away from zero, as the server saves it', () => {
    expect(computeTotals([line(-0.5, 'standard')], [STANDARD], false).taxTotal).toBe(-0.1);
  });
});
