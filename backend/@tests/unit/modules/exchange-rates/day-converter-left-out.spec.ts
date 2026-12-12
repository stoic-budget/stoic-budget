import { loadDayConverter, sumRowsOrNull } from '@/modules/exchange-rates/day-converter';
import { cashTotal } from '@/modules/goals/goal-flow-nodes';

/** A workspace in kronor: a blank row is in kronor, a padded code is its code, and neither has a rate. */
const rates = {
  getRateOrNull: async (from: string, to: string) => (from === to ? 1 : null),
  workspaceCurrency: async () => 'SEK',
  workspaceTimeZone: async () => 'UTC',
};

describe('a sum of rows with a blank or padded currency and no rate', () => {
  it.each([
    ['blank', ''],
    ['missing', null],
    ['padded', ' usd '],
  ])('is unknown, not the rest added up (%s)', async (_name, currency) => {
    const rows = [
      { amount: 10, currency: 'EUR', day: '2026-03-02' },
      { amount: 25, currency, day: '2026-03-02' },
    ];
    // Converted into euros: the blank row (kronor) and the dollar row have no rate.
    const convert = await loadDayConverter(rates as never, 'EUR', rows, 'ws-1');

    expect(sumRowsOrNull(convert, rows, 'EUR')).toBeNull();
  });
});

describe('the cash of a goal month with a blank row currency and no rate', () => {
  it('is unknown when the goal is kept in another currency than the workspace', async () => {
    const rows = [
      { total: 10, currency: 'EUR', day: '2026-03-02' },
      { total: 25, currency: ' ', day: '2026-03-02' },
    ];
    const convert = await loadDayConverter(rates as never, 'EUR', rows, 'ws-1');

    expect(cashTotal(convert, rows)).toBeNull();
  });
});
