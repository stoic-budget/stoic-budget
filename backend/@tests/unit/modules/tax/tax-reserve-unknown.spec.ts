import { describe, expect, it } from 'vitest';
import { unknownReserve } from '../../../../src/modules/tax/tax-reserve.service';

describe('a tax reserve with a row that has no rate', () => {
  const held = {
    currency: 'EUR',
    year: 2026,
    asOf: '2026-12-08',
    vat: { net: 120, outputTax: 200, inputTax: 80 },
    incomeTax: { percent: 20, earnings: 1000, amount: 200 },
    carriedOver: 50,
    payments: { categoryId: 'cat-tax', amount: 30, count: 1 },
    total: 340,
    missingRateCurrencies: ['XTS'],
  };

  it('has no figure at all, never the rest added up, and still names the currency', () => {
    const answer = unknownReserve(held);
    expect(answer.total).toBeNull();
    expect(answer.carriedOver).toBeNull();
    expect(answer.vat).toEqual({ net: null, outputTax: null, inputTax: null });
    expect(answer.incomeTax).toEqual({ percent: 20, earnings: null, amount: null });
    expect(answer.payments).toEqual({ categoryId: 'cat-tax', amount: null, count: 1 });
    expect(answer.missingRateCurrencies).toEqual(['XTS']);
  });

  it('keeps "nothing set up" as nothing set up', () => {
    const answer = unknownReserve({ ...held, vat: null, incomeTax: null });
    expect(answer.vat).toBeNull();
    expect(answer.incomeTax).toBeNull();
  });
});
