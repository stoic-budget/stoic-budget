import { assertOneKind, fitToTarget } from '@/modules/invoices/credit-note-lines';
import { priceLines, totalsOf } from '@/modules/invoices/invoice-pricing';

const line = (unitPrice: number, adjustmentPercent: number | null = null) =>
  ({ description: 'ACME line', quantity: 1, unitPrice, taxRateId: null, adjustmentPercent }) as never;

describe('fitToTarget', () => {
  it('never credits above the target when the dearest line is given away', async () => {
    const lines = [line(0.5), line(100, -100)];

    await fitToTarget({} as never, lines, false, 0.4);

    expect(totalsOf(await priceLines({} as never, lines, false)).total).toBe(0.4);
    expect(lines[1]).toMatchObject({ unitPrice: 100 });
  });
});

describe('fitToTarget in whole yen', () => {
  it('prices the fit in the note\'s own units, not in hundredths', async () => {
    const lines = [line(100.4), line(0.4)];

    await fitToTarget({} as never, lines, false, 101, 3, 0);

    expect(totalsOf(await priceLines({} as never, lines, false, 3, 0)).total).toBe(101);
  });
});

describe('assertOneKind', () => {
  const invoice = (over: Record<string, unknown>) =>
    ({
      clientId: 'client-1',
      currency: 'JPY',
      pricingVersion: 3,
      pricesIncludeTax: false,
      ...over,
    }) as never;
  const row = (over: Record<string, unknown> = {}) => ({ invoice: invoice(over) }) as never;

  it('takes invoices priced the same way', () => {
    expect(() => assertOneKind([row(), row()])).not.toThrow();
  });
  it('refuses yen invoices of whole and of hundredth units in one note', () => {
    expect(() => assertOneKind([row(), row({ pricingVersion: 2 })])).toThrow(
      expect.objectContaining({ response: expect.objectContaining({ code: 'CREDIT_NOTE_MIXED_UNITS' }) }),
    );
  });
  it('keeps the currency answer for invoices in two currencies', () => {
    expect(() => assertOneKind([row(), row({ currency: 'EUR' })])).toThrow(
      expect.objectContaining({ response: expect.objectContaining({ code: 'CREDIT_NOTE_MIXED_CURRENCIES' }) }),
    );
  });
  it('lets two versions of a currency with cents share a note', () => {
    expect(() =>
      assertOneKind([row({ currency: 'EUR' }), row({ currency: 'EUR', pricingVersion: 2 })]),
    ).not.toThrow();
  });
  it('refuses another client or another tax mode', () => {
    expect(() => assertOneKind([row(), row({ clientId: 'client-2' })])).toThrow();
    expect(() => assertOneKind([row(), row({ pricesIncludeTax: true })])).toThrow();
  });
});
