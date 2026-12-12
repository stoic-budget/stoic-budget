import { currencyCoverage } from '@/modules/exchange-rates/exchange-rate-coverage';

/** Coverage of a workspace with no rows, holding one currency dated `day` on the database's calendar. */
const coverageOfHeld = (day: string, today: string) => {
  const rows = {
    select: () => rows,
    addSelect: () => rows,
    setParameter: () => rows,
    where: () => rows,
    andWhere: () => rows,
    groupBy: () => rows,
    getRawMany: async () => [],
  };
  return currencyCoverage(
    {
      createQueryBuilder: () => rows,
      manager: { query: async () => [{ currency: 'XTS', day }] },
    } as never,
    { getRateQuote: async () => null },
    { workspaceId: 'ws-1', target: 'EUR', sinceDays: 365, today, normalize: code => code },
  );
};

describe('the day a held currency is offered a rate for', () => {
  // A rate dated tomorrow never reaches today, so the figure would stay a dash.
  it('is never after the workspace’s own today', async () => {
    const [held] = await coverageOfHeld('2026-03-30', '2026-03-29');

    expect(held.firstMissingDay).toBe('2026-03-29');
  });

  it('is the day it is dated when that has passed', async () => {
    const [held] = await coverageOfHeld('2026-01-15', '2026-03-29');

    expect(held.firstMissingDay).toBe('2026-01-15');
  });
});

describe('a currency that has rows and an earlier held item', () => {
  it('is offered a rate for the earlier day, so both are reached', async () => {
    const rows = {
      select: () => rows,
      addSelect: () => rows,
      setParameter: () => rows,
      where: () => rows,
      andWhere: () => rows,
      groupBy: () => rows,
      getRawMany: async () => [{ currency: 'XTS', rows: '2', firstDay: '2026-02-10' }],
    };
    const [found] = await currencyCoverage(
      {
        createQueryBuilder: () => rows,
        manager: {
          query: async (sql: string) =>
            sql.includes('crypto_wallets') ? [{ currency: 'XTS', day: '2026-01-15' }] : [],
        },
      } as never,
      { getRateQuote: async () => null },
      { workspaceId: 'ws-1', target: 'EUR', sinceDays: 365, today: '2026-03-29', normalize: code => code },
    );

    expect(found.firstMissingDay).toBe('2026-01-15');
  });
});

describe('rows with no currency code', () => {
  it('are in the workspace currency and name no currency without a rate', async () => {
    const rows = {
      select: () => rows,
      addSelect: () => rows,
      setParameter: () => rows,
      where: () => rows,
      andWhere: () => rows,
      groupBy: () => rows,
      getRawMany: async () => [
        { currency: '', rows: '2', firstDay: '2026-02-10' },
        { currency: ' ', rows: '1', firstDay: '2026-02-11' },
      ],
    };
    const found = await currencyCoverage(
      { createQueryBuilder: () => rows, manager: { query: async () => [] } } as never,
      { getRateQuote: async () => null },
      { workspaceId: 'ws-1', target: 'EUR', sinceDays: 365, today: '2026-03-29', normalize: code => code },
    );

    expect(found).toEqual([]);
  });
});
