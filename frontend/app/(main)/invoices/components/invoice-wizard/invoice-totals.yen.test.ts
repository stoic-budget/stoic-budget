import { describe, expect, it } from 'vitest';
import { pricingDecimalsOf } from '@/app/lib/contracts/money/pricing';
import { money } from '@/app/shared/invoices/[token]/InvoiceLineRows';
import { computeTotals, lineAmount, type TaxRateOption } from './invoice-totals';

const REDUCED: TaxRateOption = { id: 'r10', name: 'Reduced 10%', rate: 10 };
const FOOD: TaxRateOption = { id: 'r8', name: 'Food 8%', rate: 8 };
const line = (quantity: number, unitPrice: number, taxRateId?: string, adjustmentPercent?: number) => ({
  description: 'ACME line',
  quantity,
  unitPrice,
  taxRateId,
  adjustmentPercent,
});
const lines = [line(3, 333.33, 'r10'), line(2.5, 199.99, 'r8', -5), line(1, 0.5)];

describe('the wizard preview of a yen invoice', () => {
  it('a new one is priced in whole yen, as the server prices a version 3 document', () => {
    const decimals = pricingDecimalsOf('JPY', 3);
    expect(computeTotals(lines, [REDUCED, FOOD], false, 3, decimals)).toEqual({
      subtotal: 1476,
      taxTotal: 138,
      total: 1614,
    });
    expect(lines.map(item => lineAmount(item, decimals))).toEqual([1000, 475, 1]);
  });

  it('a saved one of an older version keeps its hundredths (same as the legacy server figures)', () => {
    for (const version of [1, 2]) {
      const decimals = pricingDecimalsOf('JPY', version);
      expect(computeTotals(lines, [REDUCED, FOOD], false, version, decimals)).toEqual({
        subtotal: 1475.47,
        taxTotal: 138,
        total: 1613.47,
      });
    }
  });

  it('a euro invoice of the newest version is unchanged', () => {
    const decimals = pricingDecimalsOf('EUR', 3);
    expect(decimals).toBe(2);
    expect(computeTotals([line(3, 12.35, 'r10')], [REDUCED], false, 3, decimals)).toEqual(
      computeTotals([line(3, 12.35, 'r10')], [REDUCED], false),
    );
  });

  it('every figure is a whole yen and net + tax = gross, over many generated invoices', () => {
    let seed = 7;
    const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let round = 0; round < 300; round += 1) {
      const generated = Array.from({ length: 1 + Math.floor(next() * 5) }, () =>
        line(
          1 + Math.floor(next() * 20) / 2,
          Math.floor(next() * 500000) / 100,
          next() < 0.7 ? 'r10' : undefined,
          next() < 0.3 ? Math.floor(next() * 40) - 20 : undefined,
        ),
      );
      for (const inclusive of [false, true]) {
        const totals = computeTotals(generated, [REDUCED], inclusive, 3, 0);
        expect([totals.subtotal, totals.taxTotal, totals.total].every(Number.isInteger)).toBe(true);
        expect(totals.subtotal + totals.taxTotal).toBe(totals.total);
      }
    }
  });
});

describe('the public invoice page prints in the document decimals', () => {
  it('a new yen document has none; the others have two, as before', () => {
    expect(money('1614', 'JPY', 0)).toBe('1614 JPY');
    expect(money('1613.47', 'JPY')).toBe('1613.47 JPY');
    expect(Number(money('1614', 'JPY', 0).replace(' JPY', ''))).toBe(1614);
  });
});
