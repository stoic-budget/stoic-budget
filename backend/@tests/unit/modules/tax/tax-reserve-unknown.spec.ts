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
    missing: [{ currency: 'XTS', firstDay: '2026-01-02' }],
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

describe('TaxReserveService.getReserve with a row that has no rate', () => {
  it('answers unknown figures and names the currency, so it is not just a pure helper', async () => {
    const { TaxReserveService } = await import('../../../../src/modules/tax/tax-reserve.service');
    const rows = (): unknown =>
      new Proxy(
        {},
        {
          get: (_t, key) =>
            key === 'getMany'
              ? async () => []
              : key === 'getRawOne'
                ? async () => ({ first: null })
                : () => rows(),
        },
      );
    const service = new TaxReserveService(
      { createQueryBuilder: () => rows() } as never,
      {
        findOne: async () => ({
          currency: 'EUR',
          vatStatus: 'registered',
          taxJurisdiction: { id: 'j' },
        }),
      } as never,
      { find: async () => [] } as never,
      {
        computeTotals: async () => ({
          currency: 'XTS',
          outputTax: 100,
          inputTax: 20,
          netPayable: 80,
          missingRates: [],
        }),
      } as never,
      {
        getReserveSettings: async () => ({ percent: null, paymentsCategoryId: null }),
        reserveSetUpOn: async () => null,
      } as never,
      { getRateOrNull: async () => null } as never,
    );

    const reserve = await service.getReserve('ws-1', new Date('2026-12-08T10:00:00Z'));

    expect(reserve.total).toBeNull();
    expect(reserve.vat).toEqual({ net: null, outputTax: null, inputTax: null });
    expect(reserve.missingRateCurrencies).toEqual(['XTS']);
    expect(reserve.missing).toEqual([{ currency: 'XTS', firstDay: '2026-12-08' }]);
  });
});

describe('TaxReserveService.getReserve with an invoice payment waiting for its VAT', () => {
  it('does not take the share of the gross: earnings are unknown, the invoice currency named', async () => {
    const { TaxReserveService } = await import('../../../../src/modules/tax/tax-reserve.service');
    const waiting = {
      id: 'tx-1',
      amount: '500',
      currency: 'EUR',
      taxSource: 'parsed',
      taxAmount: null,
      transactionDate: new Date('2026-03-02'),
    };
    const rows = (): unknown =>
      new Proxy(
        {},
        {
          get: (_t, key) =>
            key === 'getMany'
              ? async () => [waiting]
              : key === 'getRawOne'
                ? async () => ({ first: null })
                : () => rows(),
        },
      );
    const service = new TaxReserveService(
      {
        createQueryBuilder: () => rows(),
        find: async () => [{ ...waiting }],
        manager: { query: async () => [{ currency: 'USD' }], exists: async () => false },
      } as never,
      { findOne: async () => ({ currency: 'EUR', vatStatus: 'not_registered' }) } as never,
      { find: async () => [] } as never,
      {} as never,
      {
        getReserveSettings: async () => ({ percent: 20, paymentsCategoryId: null }),
        reserveSetUpOn: async () => null,
      } as never,
      { getRateOrNull: async () => null } as never,
    );

    const reserve = await service.getReserve('ws-1', new Date('2026-12-08T10:00:00Z'));

    expect(reserve.total).toBeNull();
    expect(reserve.missingRateCurrencies).toEqual(['USD']);
  });
});
