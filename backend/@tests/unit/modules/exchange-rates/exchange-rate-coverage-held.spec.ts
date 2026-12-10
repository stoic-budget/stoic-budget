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
