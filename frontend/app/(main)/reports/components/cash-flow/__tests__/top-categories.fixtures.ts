import type { TopLeaderboard } from '@/app/lib/contracts';

/*
 * What the server answers for the Top categories table of February 2026: a software row (one
 * counted transaction of 320, whose own receipt is not counted again) and a travel row (one
 * transaction of 45), as the reports count them. The page does no summing of its own.
 */

const row = (id: string, label: string, total: number, lastDate: string) => ({
  id,
  label,
  color: null,
  icon: null,
  sourceChannel: 'bank' as const,
  count: 1,
  total,
  average: total,
  lastDate,
});

const ANSWER: TopLeaderboard = {
  currency: 'USD',
  type: 'expense',
  groupBy: 'category',
  dateFrom: '2026-02-01',
  dateTo: '2026-02-28',
  count: 2,
  missing: [],
  totals: { total: 365, statementTotal: 365, receiptTotal: 0, operations: 2 },
  comparison: null,
  rows: [
    row('bank:software', 'Software', 320, '2026-02-10'),
    row('bank:travel', 'Travel', 45, '2026-02-12'),
  ],
  records: [],
};

/** The same period when a currency has no rate: no total, no rows, and what to fix. */
export const UNRATED_ANSWER: TopLeaderboard = {
  ...ANSWER,
  count: 1,
  totals: null,
  rows: [],
  missing: [{ currency: 'ZZM', firstDay: '2026-02-16' }],
};

/** The mocked `apiClient.get`: the one endpoint the Top categories table reads. */
export function leaderboardResponse(
  url: string,
  config?: { params?: { rowId?: string } },
): Promise<unknown> {
  if (url !== '/reports/top-leaderboard') {
    return Promise.reject(new Error(`Unhandled request: ${url}`));
  }
  const rowId = config?.params?.rowId;
  return Promise.resolve({
    data: {
      ...ANSWER,
      records: rowId
        ? [
            {
              id: 'tx-1',
              date: '2026-02-10',
              sourceChannel: 'bank',
              amount: 320,
              currency: 'USD',
            },
          ]
        : [],
    },
  });
}
