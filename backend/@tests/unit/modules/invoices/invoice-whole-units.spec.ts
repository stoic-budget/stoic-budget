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

    expect(answer).toMatchObject({ code: 'REQUEST_INVALID', issues: [expect.stringContaining('lineItems.1.unitPrice')] });
    expect(codeOf(() => assertWholeUnitLines('USD', 3, [line(1, 1.2345)]))).toBeDefined();
  });

  it('takes hundredths in every currency', () => {
    expect(() => assertWholeUnitLines('KWD', 3, [line(1, 1.23), line(3, 0.1)])).not.toThrow();
  });
});
