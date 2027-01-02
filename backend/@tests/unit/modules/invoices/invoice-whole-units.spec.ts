import { assertWholeUnitLines } from '@/modules/invoices/invoice-whole-units';

const line = (quantity: number, unitPrice: number) => ({ quantity, unitPrice });
const codeOf = (run: () => void): unknown => {
  try {
    run();
  } catch (error) {
    return (error as { getResponse(): unknown }).getResponse();
  }
  return undefined;
};

describe('assertWholeUnitLines', () => {
  it('takes whole amounts, also from a fractional quantity or price that comes out whole', () => {
    expect(() =>
      assertWholeUnitLines('JPY', 3, [line(1, 1000), line(1.5, 1000), line(2, 12.5), line(0, 7.7)]),
    ).not.toThrow();
  });

  it('refuses a half yen and names the line', () => {
    const answer = codeOf(() => assertWholeUnitLines('jpy', 3, [line(1, 1000), line(1, 0.5)]));

    expect(answer).toMatchObject({ code: 'INVOICE_FRACTIONAL_UNITS', params: { line: 2, currency: 'JPY' } });
  });

  it('refuses 3 x 333.33, which would be rounded behind the typed figures', () => {
    expect(codeOf(() => assertWholeUnitLines('JPY', 3, [line(3, 333.33)]))).toBeDefined();
  });

  it('leaves cents alone: an older yen document and every other currency', () => {
    expect(() => assertWholeUnitLines('JPY', 2, [line(3, 333.33)])).not.toThrow();
    expect(() => assertWholeUnitLines('EUR', 3, [line(3, 333.33)])).not.toThrow();
  });
});

describe('a unit price finer than the stored hundredths', () => {
  it('refuses KWD 1.234 and USD 1.2345 on the line, instead of cutting them', () => {
    const answer = codeOf(() => assertWholeUnitLines('KWD', 3, [line(1, 5), line(1, 1.234)]));

    expect(answer).toMatchObject({ code: 'INVOICE_LINE_UNIT_PRICE_DECIMALS', params: { line: 2 } });
    expect(codeOf(() => assertWholeUnitLines('USD', 3, [line(1, 1.2345)]))).toBeDefined();
  });

  it('takes hundredths in every currency', () => {
    expect(() => assertWholeUnitLines('KWD', 3, [line(1, 1.23), line(3, 0.1)])).not.toThrow();
  });
});

describe('a quantity finer than the stored hundredths', () => {
  it('refuses 0.333 hours instead of issuing the line for 0.33 (#2072)', () => {
    const answer = codeOf(() => assertWholeUnitLines('EUR', 3, [line(1, 50), line(0.333, 90)]));

    expect(answer).toMatchObject({ code: 'INVOICE_LINE_QUANTITY_DECIMALS', params: { line: 2 } });
  });

  it('names the first line that is too fine, whichever of its figures it is (#2079)', () => {
    const answer = codeOf(() =>
      assertWholeUnitLines('EUR', 3, [line(1, 50), line(1, 9.999), line(0.333, 90)]),
    );

    expect(answer).toMatchObject({ code: 'INVOICE_LINE_UNIT_PRICE_DECIMALS', params: { line: 2 } });
  });

  it('checks line by line, the quantity before the price, as the form shows them (#2079)', () => {
    expect(codeOf(() => assertWholeUnitLines('EUR', 3, [line(0.333, 50), line(1, 1.234)]))).toMatchObject({
      code: 'INVOICE_LINE_QUANTITY_DECIMALS',
      params: { line: 1 },
    });
    expect(codeOf(() => assertWholeUnitLines('EUR', 3, [line(1, 1), line(0.333, 1.234)]))).toMatchObject({
      code: 'INVOICE_LINE_QUANTITY_DECIMALS',
      params: { line: 2 },
    });
  });

  it('takes quantities in hundredths: 1.5 days, 0.25 and 0.1 hours', () => {
    expect(() => assertWholeUnitLines('EUR', 3, [line(1.5, 400), line(0.25, 90), line(0.1, 90)])).not.toThrow();
  });
});
