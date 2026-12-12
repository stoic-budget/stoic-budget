import { describe, expect, it } from 'vitest';
import { TaxReserveService } from '../../../../src/modules/tax/tax-reserve.service';

/** A query builder that answers every chain with `rows` and no first book year. */
const query = (rows: unknown[]): unknown =>
  new Proxy(
    {},
    {
      get: (_t, key) =>
        key === 'getMany'
          ? async () => rows
          : key === 'getRawOne'
            ? async () => ({ first: null })
            : () => query(rows),
    },
  );

describe('TaxReserveService.getReserve with a row whose currency code is blank', () => {
  it.each([
    ['empty', ''],
    ['spaces only', '   '],
  ])('counts a %s code in the workspace currency, naming no missing rate', async (_name, code) => {
    const row = {
      id: 'tx-1',
      amount: '500',
      currency: code,
      taxAmount: null,
      taxNetAmount: null,
      transactionDate: new Date('2026-03-02'),
    };
    const rateLookups: string[] = [];
    const service = new TaxReserveService(
      {
        createQueryBuilder: () => query([row]),
        find: async () => [],
        manager: { exists: async () => false },
      } as never,
      { findOne: async () => ({ currency: 'EUR', vatStatus: 'not_registered' }) } as never,
      { find: async () => [] } as never,
      {} as never,
      {
        getReserveSettings: async () => ({ percent: 20, paymentsCategoryId: null }),
        reserveSetUpOn: async () => null,
      } as never,
      {
        getRateOrNull: async (from: string) => {
          rateLookups.push(from);
          return null;
        },
      } as never,
    );

    const reserve = await service.getReserve('ws-1', new Date('2026-12-08T10:00:00Z'));

    expect(reserve.missingRateCurrencies).toEqual([]);
    expect(reserve.incomeTax?.earnings).toBe(500);
    expect(reserve.total).toBe(100);
    expect(rateLookups).toEqual([]);
  });
});
