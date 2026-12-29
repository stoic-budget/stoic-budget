import fc from 'fast-check';
import {
  lineAmount,
  priceLineAmounts,
  pricingDecimalsOf,
  roundPriced,
  WHOLE_UNIT_PRICING_VERSION,
} from '@/contracts/money/pricing';
import { creditedLines, fitToTarget, noteEach } from '@/modules/invoices/credit-note-lines';
import {
  docDecimals,
  docLines,
  docPriced,
  docTotals,
  PRICING_VERSION,
  priceEach,
} from '@/modules/invoices/invoice-pricing';
import { money, plainAmount, printingOf, unitMoney } from '@/modules/invoices/invoice-money-print';
import { assertWholeUnitLines } from '@/modules/invoices/invoice-whole-units';
import { InvoicesController } from '@/modules/invoices/invoices.controller';

const RATES: Record<string, string> = { r0: '0', r8: '8', r10: '10', r19: '19' };
const manager = {
  getRepository: () => ({
    findBy: async () =>
      Object.entries(RATES).map(([id, rate]) => ({ id, rate, name: `VAT ${rate}`, isReverseCharge: false })),
  }),
} as never;

const lineArb = fc.record({
  description: fc.constant('ACME line'),
  quantity: fc.integer({ min: 1, max: 40 }).map(n => n / 2),
  unitPrice: fc.integer({ min: 0, max: 5_000_000 }).map(n => n / 100),
  adjustmentPercent: fc.option(fc.integer({ min: -30, max: 30 }), { nil: undefined }),
  taxRateId: fc.constantFrom('r0', 'r8', 'r10', 'r19', null),
  categoryId: fc.constant(null),
});
const linesArb = fc.array(lineArb, { minLength: 1, maxLength: 6 });
const yen = (pricesIncludeTax: boolean) => ({ pricesIncludeTax, pricingVersion: PRICING_VERSION, currency: 'JPY' });

describe('which documents are priced in whole units', () => {
  it('only a zero-decimal currency, only from version 3', () => {
    expect(WHOLE_UNIT_PRICING_VERSION).toBe(3);
    expect(PRICING_VERSION).toBe(3);
    expect(['JPY', 'KRW', 'VND', 'jpy'].map(c => pricingDecimalsOf(c, 3))).toEqual([0, 0, 0, 0]);
    expect(['JPY', 'KRW'].map(c => pricingDecimalsOf(c, 2))).toEqual([2, 2]);
    expect(['JPY', 'KRW'].map(c => pricingDecimalsOf(c, 1))).toEqual([2, 2]);
    expect(['EUR', 'USD', 'KWD', 'BHD', null, 'XXX'].map(c => pricingDecimalsOf(c, 3))).toEqual([2, 2, 2, 2, 2, 2]);
  });

  it('rounds half away from zero in whole units, and keeps hundredths otherwise', () => {
    expect([2.5, -2.5, 0.5, -0.5, 1.49].map(v => roundPriced(v, 0))).toEqual([3, -3, 1, -1, 1]);
    expect(Object.is(roundPriced(-0.2, 0), 0)).toBe(true);
    expect([roundPriced(1.234, 2), roundPriced(2.345678, 2)]).toEqual([1.23, 2.35]);
  });
});

describe('a new yen invoice is priced in whole yen', () => {
  it('prices the half-yen lines to whole yen and reads back the same totals', async () => {
    const lines = [
      { description: 'x', quantity: 3, unitPrice: 333.33, taxRateId: 'r10', categoryId: null },
      { description: 'x', quantity: 2.5, unitPrice: 199.99, adjustmentPercent: -5, taxRateId: 'r8', categoryId: null },
      { description: 'x', quantity: 1, unitPrice: 0.5, taxRateId: null, categoryId: null },
    ] as never[];

    // 999.99 -> 1000, 499.975 -> 500 less 5 % (25) -> 475, 0.5 -> 1 (away from zero)
    expect(await docTotals(manager, lines, yen(false))).toEqual({ subtotal: 1476, taxTotal: 138, total: 1614 });
  });

  it('is cents again for the same lines in a version 2 document', async () => {
    const lines = [{ description: 'x', quantity: 3, unitPrice: 333.33, taxRateId: 'r10', categoryId: null }] as never[];
    expect(await docTotals(manager, lines, { ...yen(false), pricingVersion: 2 })).toEqual({
      subtotal: 999.99,
      taxTotal: 100,
      total: 1099.99,
    });
  });

  it('property: every figure is a whole yen; net + tax = gross; the parts add up to the total', async () => {
    await fc.assert(
      fc.asyncProperty(linesArb, fc.boolean(), async (lines, includeTax) => {
        const doc = yen(includeTax);
        const priced = await docPriced(manager, lines as never[], doc);
        const printed = await docLines(manager, lines as never[], doc);
        const totals = await docTotals(manager, lines as never[], doc);

        for (const line of priced) {
          expect(line.netMinor % 100).toBe(0);
          expect(line.taxMinor % 100).toBe(0);
          expect(line.netMinor + line.taxMinor).toBe(line.grossMinor);
        }
        for (const line of printed) {
          expect([line.netAmount, line.taxAmount, line.grossAmount].every(Number.isInteger)).toBe(true);
        }
        const sum = (pick: (l: (typeof printed)[number]) => number) =>
          printed.reduce((total, line) => total + pick(line), 0);
        expect(sum(l => l.netAmount)).toBe(totals.subtotal);
        expect(sum(l => l.taxAmount)).toBe(totals.taxTotal);
        expect(sum(l => l.grossAmount)).toBe(totals.total);
        expect(totals.subtotal + totals.taxTotal).toBe(totals.total);
      }),
      { numRuns: 300 },
    );
  });

  it('property: tax-included lines keep the quoted total whenever the whole-yen lines can', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.integer({ min: 1, max: 900_000 }), { minLength: 1, maxLength: 5 }),
        async prices => {
          const lines = prices.map(unitPrice => ({
            description: 'x', quantity: 1, unitPrice, taxRateId: 'r10', categoryId: null,
          }));
          const { total, subtotal, taxTotal } = await docTotals(manager, lines as never[], yen(true));
          expect(total).toBe(prices.reduce((a, b) => a + b, 0));
          expect(subtotal + taxTotal).toBe(total);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('property: the preview core (priceLineAmounts, decimals 0) gives the server figures', async () => {
    await fc.assert(
      fc.asyncProperty(linesArb, async lines => {
        const direct = priceLineAmounts(
          lines.map(item => ({
            amountMinor: Math.round(lineAmount(item as never, 0) * 100),
            rate: Number(RATES[item.taxRateId ?? 'r0']),
            isInclusive: false,
            isReverseCharge: false,
          })),
          PRICING_VERSION,
          0,
        );
        const server = await docPriced(manager, lines as never[], yen(false));
        expect(direct.map(l => l.grossMinor)).toEqual(server.map(l => l.grossMinor));
      }),
      { numRuns: 200 },
    );
  });
});

describe('printing a document', () => {
  it('a new yen document prints whole units; an old one and other currencies print two decimals', () => {
    const fresh = printingOf({ currency: 'JPY', pricingVersion: 3 });
    const old = printingOf({ currency: 'JPY', pricingVersion: 2 });
    const euro = printingOf({ currency: 'EUR', pricingVersion: 3 });
    expect([money(1476, fresh), money(1476, old), money(1476, euro)]).toEqual([
      '1476 JPY',
      '1476.00 JPY',
      '1476.00 EUR',
    ]);
    expect(unitMoney(12.5, fresh)).toBe('12.50 JPY');
    expect(unitMoney(12, fresh)).toBe('12 JPY');
    expect(plainAmount(1614, docDecimals({ currency: 'KRW', pricingVersion: 3 }))).toBe('1614');
  });

  it('property: parse(print(total)) is the total the document counted', () => {
    const fresh = printingOf({ currency: 'JPY', pricingVersion: 3 });
    fc.assert(
      fc.property(fc.integer({ min: -1_000_000_000, max: 1_000_000_000 }), total => {
        expect(Number(money(total, fresh).replace(' JPY', ''))).toBe(total);
      }),
    );
  });
});

describe('a partial credit of a new yen invoice', () => {
  it('property: its lines are whole yen and fit at or just under what was asked', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.integer({ min: 100, max: 900_000 }), { minLength: 1, maxLength: 4 }),
        fc.integer({ min: 1, max: 99 }),
        async (prices, percent) => {
          const invoiceLines = prices.map(unitPrice => ({
            description: 'x', quantity: 1, unitPrice, taxRateId: 'r10', categoryId: null, adjustmentPercent: null,
          }));
          const owed = prices.reduce((a, b) => a + b, 0);
          const target = Math.max(1, Math.floor((owed * percent) / 100));
          const rows = creditedLines(
            { invoice: {}, lines: invoiceLines, factor: target / owed, target } as never,
            'INV-1: ',
            0,
          );
          await fitToTarget(manager, rows as never[], true, target, PRICING_VERSION, 0);
          const { total } = await docTotals(manager, rows as never[], yen(true));
          expect(total).toBeLessThanOrEqual(target);
          expect(target - total).toBeLessThanOrEqual(1);
          expect(rows.every(row => Number.isInteger(row.unitPrice))).toBe(true);
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe('a credit note over a new yen invoice is priced in whole yen, as the invoice is', () => {
  const lines = [
    { description: 'ACME line', quantity: 1, unitPrice: 12.5, taxRateId: 'r10', categoryId: null },
  ];
  const totals = (priced: Array<{ netMinor: number; taxMinor: number; grossMinor: number }>) => ({
    net: priced.reduce((sum, l) => sum + l.netMinor, 0) / 100,
    tax: priced.reduce((sum, l) => sum + l.taxMinor, 0) / 100,
    gross: priced.reduce((sum, l) => sum + l.grossMinor, 0) / 100,
  });

  it('prices each group with the document decimals, so the note total equals the invoice total', async () => {
    const invoice = await docTotals(manager, lines as never, yen(false));
    const eachWhole = await priceEach(manager, [{ lines: lines as never }], false, PRICING_VERSION, 0);
    const eachCents = await priceEach(manager, [{ lines: lines as never }], false, PRICING_VERSION, 2);
    const viaNote = await noteEach(manager, [{ lines: lines as never }], { ...yen(false) } as never);

    expect(viaNote).toEqual(eachWhole);
    expect(eachWhole).not.toEqual(eachCents);
    expect(totals(eachWhole)).toEqual({ net: 13, tax: 1, gross: 14 });
    expect(totals(eachCents)).toEqual({ net: 12.5, tax: 1.25, gross: 13.75 });
    expect(invoice.total).toBe(14);
  });
});

describe('late fee quote in whole units', () => {
  const quoteFor = (overdue: Array<{ currency: string; amount: number }>) => {
    const settings = { get: async () => ({ lateFeePercent: 1.5 }) };
    const ageing = { overdueByCurrency: async () => overdue };
    const none = {} as never;
    return new InvoicesController(none, none, settings as never, ageing as never, none, none, none).lateFee(
      { clientId: 'client-1' },
      'workspace-1',
    );
  };

  it('quotes a yen fee the new invoice can carry, cents for other currencies (#1910)', async () => {
    const overdueYen = 12_345; // 1.5% is 185.175 yen
    const quote = await quoteFor([
      { currency: 'JPY', amount: overdueYen },
      { currency: 'EUR', amount: 123.45 },
    ]);
    const fee = (currency: string) => quote.amounts.find(row => row.currency === currency)?.fee as number;

    expect(fee('JPY')).toBe(Math.round((overdueYen * 1.5) / 100));
    expect(fee('EUR')).toBe(1.85);
    expect(() => assertWholeUnitLines('JPY', PRICING_VERSION, [{ quantity: 1, unitPrice: fee('JPY') }])).not.toThrow();
  });
});
