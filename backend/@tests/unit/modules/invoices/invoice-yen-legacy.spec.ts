import { fitToTarget } from '@/modules/invoices/credit-note-lines';
import { docLines, docPriced, docTotals } from '@/modules/invoices/invoice-pricing';

/**
 * Characterization of how a yen (zero-decimal) invoice issued before whole-yen pricing
 * (#1216) is priced: in hundredths, as it always was. These figures are what origin
 * produced; a document of version 1 or 2 must keep them byte for byte.
 */
const manager = {
  getRepository: () => ({
    findBy: async () => [
      { id: 'r10', rate: '10', name: 'Reduced', isReverseCharge: false },
      { id: 'r8', rate: '8', name: 'Food', isReverseCharge: false },
    ],
  }),
} as never;

const line = (overrides: Record<string, unknown>) =>
  ({
    description: 'ACME line',
    quantity: 1,
    unitPrice: 0,
    taxRateId: null,
    categoryId: null,
    ...overrides,
  }) as never;

const fractional = [
  line({ quantity: 3, unitPrice: 333.33, taxRateId: 'r10' }),
  line({ quantity: 2.5, unitPrice: 199.99, adjustmentPercent: -5, taxRateId: 'r8' }),
  line({ quantity: 1, unitPrice: 0.5 }),
];

const doc = (pricesIncludeTax: boolean, pricingVersion: number) => ({
  pricesIncludeTax,
  pricingVersion,
  currency: 'JPY',
});

describe('a yen invoice issued before whole-yen pricing keeps its numbers', () => {
  it.each([1, 2])('version %i, tax excluded: totals carry hundredths', async version => {
    expect(await docTotals(manager, fractional, doc(false, version))).toMatchSnapshot();
    expect(await docPriced(manager, fractional, doc(false, version))).toMatchSnapshot();
  });

  it.each([1, 2])('version %i, tax included: totals carry hundredths', async version => {
    expect(await docTotals(manager, fractional, doc(true, version))).toMatchSnapshot();
    expect(await docLines(manager, fractional, doc(true, version))).toMatchSnapshot();
  });

  it('a negative (credit) amount keeps its cents in both versions', async () => {
    const credit = [line({ unitPrice: -2.5, taxRateId: 'r10' }), line({ unitPrice: -0.25 })];
    expect(await docTotals(manager, credit, doc(false, 1))).toMatchSnapshot();
    expect(await docTotals(manager, credit, doc(false, 2))).toMatchSnapshot();
  });

  it('a partial credit fits its target in cents, not in yen', async () => {
    const rows = [line({ unitPrice: 777.77, taxRateId: 'r10' }), line({ unitPrice: 12.34 })];
    await fitToTarget(manager, rows as never, false, 500.01, 1);
    expect(rows.map(row => (row as { unitPrice: number }).unitPrice)).toMatchSnapshot();
  });
});
