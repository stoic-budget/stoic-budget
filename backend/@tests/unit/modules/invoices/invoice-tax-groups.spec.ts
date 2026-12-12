import fc from 'fast-check';
import { vatBreakdownOf } from '@/modules/e-invoices/einvoice-totals';
import { roundByRateGroup } from '@/modules/invoices/invoice-tax-groups';
import { computeTax } from '@/modules/tax/tax-calculation';

const line = (amountMinor: number, rate: number, isInclusive: boolean) => ({
  rate,
  isInclusive,
  isReverseCharge: false,
  breakdown: computeTax({ amountMinor, rate, isInclusive }),
});

function price(lines: ReturnType<typeof line>[], version = 1) {
  const priced = roundByRateGroup(
    lines.map(l => l.breakdown),
    lines.map(({ rate, isInclusive, isReverseCharge }) => ({ rate, isInclusive, isReverseCharge })),
    version,
  );
  const sum = (field: 'netMinor' | 'taxMinor' | 'grossMinor') =>
    priced.reduce((total, l) => total + l[field], 0);
  // What the e-invoice writes for the same lines: tax rounded once on the base.
  const xml = vatBreakdownOf(
    priced.map((l, i) => ({ category: 'S', rate: lines[i].rate, net: l.netMinor / 100 }) as never),
  );
  const xmlTax = xml.reduce((total, g) => total + g.taxCents, 0);
  return { priced, net: sum('netMinor'), tax: sum('taxMinor'), gross: sum('grossMinor'), xmlTax };
}

describe('roundByRateGroup', () => {
  it('keeps the quoted total of tax-inclusive prices and matches the e-invoice', () => {
    // 3 × 10.00 including 19 %: 4.79 of tax on 25.21, not 3 × 1.60.
    const { net, tax, gross, xmlTax } = price([line(1000, 19, true), line(1000, 19, true), line(1000, 19, true)]);

    expect({ net, tax, gross }).toEqual({ net: 2521, tax: 479, gross: 3000 });
    expect(xmlTax).toBe(tax);
  });

  it('rounds the tax of net prices once, as the e-invoice does', () => {
    // 3 × 12.35 net at 19 %: 7.04 of tax, 44.09 in all, not 44.10.
    const { net, tax, gross, xmlTax } = price([line(1235, 19, false), line(1235, 19, false), line(1235, 19, false)]);

    expect({ net, tax, gross }).toEqual({ net: 3705, tax: 704, gross: 4409 });
    expect(xmlTax).toBe(tax);
  });

  it('rounds each rate on its own and leaves untaxed lines alone', () => {
    const { priced } = price([line(1235, 19, false), line(1000, 7, false), line(500, 0, false)]);

    expect(priced.map(l => l.taxMinor)).toEqual([235, 70, 0]);
  });

  it('keeps every line consistent: net plus tax is its gross', () => {
    const { priced } = price([line(1000, 19, true), line(333, 19, true), line(1, 19, true)]);

    for (const l of priced) expect(l.netMinor + l.taxMinor).toBe(l.grossMinor);
  });

  it('never moves a quoted tax-inclusive price, even where no net reaches it', () => {
    // 1.10 including 19 %: no net plus its rounded tax makes 1.10.
    const { gross } = price([line(110, 19, true)]);

    expect(gross).toBe(110);
  });

  it('gives the moved cent to the largest line first', () => {
    const { priced } = price([line(100, 19, false), line(1235, 19, false), line(1235, 19, false)]);

    // 25.70 net at 19 %: 4.88 of tax once, against 0.19 + 2.35 + 2.35 = 4.89 per line.
    expect(priced.map(l => l.taxMinor)).toEqual([19, 234, 235]);
  });
});

describe('roundByRateGroup by pricing version', () => {
  const credit = [line(-50, 5, false)];
  const taxing = credit.map(({ rate, isInclusive, isReverseCharge }) => ({
    rate,
    isInclusive,
    isReverseCharge,
  }));
  const taxOf = (version?: number) =>
    roundByRateGroup(
      credit.map(l => l.breakdown),
      taxing,
      version,
    )[0].taxMinor;

  // -0.50 at 5 % is -0.025 of tax: a half cent, which only the two versions read differently.
  it('keeps a document issued before the money core exactly as it was (version 1)', () => {
    expect(taxOf()).toBe(-2);
    expect(taxOf(1)).toBe(-2);
  });

  it('rounds a half cent away from zero in new documents (version 2)', () => {
    expect(taxOf(2)).toBe(-3);
  });

  it('reads the same in both versions wherever there is no half cent or the sum is positive', () => {
    const rows = [line(1235, 19, false), line(1235, 19, false), line(1235, 19, false)];
    const run = (version: number) =>
      roundByRateGroup(
        rows.map(l => l.breakdown),
        rows.map(({ rate, isInclusive, isReverseCharge }) => ({ rate, isInclusive, isReverseCharge })),
        version,
      ).map(l => l.taxMinor);
    expect(run(2)).toEqual(run(1));
  });
});

describe('pricing versions on every document that can be made', () => {
  const lines = fc.array(
    fc.record({
      cents: fc.integer({ min: 0, max: 5_000_000 }),
      rate: fc.constantFrom(5, 7, 10, 19, 20, 21),
      inclusive: fc.boolean(),
    }),
    { minLength: 1, maxLength: 6 },
  );

  it('version 2 prices exactly as version 1 when no amount is negative', () => {
    fc.assert(
      fc.property(lines, rows => {
        const built = rows.map(r => line(r.cents, r.rate, r.inclusive));
        const one = price(built, 1);
        const two = price(built, 2);
        expect(two.priced.map(l => l.taxMinor)).toEqual(one.priced.map(l => l.taxMinor));
        expect(two.priced.map(l => l.netMinor)).toEqual(one.priced.map(l => l.netMinor));
      }),
    );
  });
});
