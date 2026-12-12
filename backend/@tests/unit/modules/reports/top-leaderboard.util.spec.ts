import {
  compareTotals,
  expandByTag,
  type LeaderboardEntry,
  previousRange,
  rowIdOf,
  sourceChannelOf,
  summarize,
} from '../../../../src/modules/reports/top-leaderboard.util';

const entry = (over: Partial<LeaderboardEntry> = {}): LeaderboardEntry => ({
  label: 'Groceries',
  color: null,
  icon: null,
  sourceChannel: 'bank',
  documentId: 'doc-1',
  day: '2026-03-04',
  amount: 10,
  id: 'row-1',
  faceAmount: 10,
  currency: 'EUR',
  documented: false,
  ...over,
});

describe('top leaderboard grouping', () => {
  it('adds rows of one label and channel into one row, whatever the case', () => {
    const { rows, totals } = summarize(
      [entry({ amount: 1.01 }), entry({ label: 'GROCERIES', amount: 2.02, day: '2026-03-09' })],
      'EUR',
      false,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ count: 2, total: 3.03, average: 1.52, lastDate: '2026-03-09' });
    expect(totals).toEqual({ total: 3.03, statementTotal: 3.03, receiptTotal: 0, operations: 2 });
  });

  it('adds up the part a receipt documents, each row once even when a tag files it twice', () => {
    const once = [
      entry({ id: 'row-1', amount: 4.01, documented: true }),
      entry({ id: 'row-2', amount: 6, documented: false }),
    ];
    const filed = [
      ...once,
      entry({ id: 'row-1', amount: 4.01, documented: true, label: 'Second tag' }),
    ];

    const { totals } = summarize(filed, 'EUR', false, once);

    expect(totals).toEqual({ total: 10.01, statementTotal: 10.01, receiptTotal: 4.01, operations: 2 });
  });

  it('keeps one label of two channels as two rows', () => {
    const { rows } = summarize(
      [entry(), entry({ sourceChannel: 'crypto', id: 'row-2' })],
      'EUR',
      false,
    );
    expect(rows.map(row => row.id).sort()).toEqual(['bank:groceries', 'crypto:groceries']);
  });

  it('lets a refund take spending off and sorts the largest first', () => {
    const { rows, totals } = summarize(
      [
        entry({ label: 'Travel', amount: 5 }),
        entry({ label: 'Food', amount: 20 }),
        entry({ label: 'Food', amount: -2.5 }),
      ],
      'EUR',
      false,
    );
    expect(rows.map(row => [row.label, row.total])).toEqual([
      ['Food', 17.5],
      ['Travel', 5],
    ]);
    expect(totals.total).toBe(22.5);
  });

  it('counts a statement once however many rows it has when counting documents', () => {
    const entries = [
      entry({ label: 'Example Bank', documentId: 'a' }),
      entry({ label: 'Example Bank', documentId: 'a', id: 'row-2' }),
      entry({ label: 'Example Bank', documentId: 'b', id: 'row-3' }),
    ];
    const byDocument = summarize(entries, 'EUR', true);
    expect(byDocument.rows[0].count).toBe(2);
    expect(byDocument.totals.operations).toBe(2);
    expect(summarize(entries, 'EUR', false).totals.operations).toBe(3);
  });

  it('rounds the float tail of a sum to the currency (yen have no decimals)', () => {
    const entries = [entry({ amount: 0.1 }), entry({ amount: 0.2 })];
    expect(summarize(entries, 'EUR', false).totals.total).toBe(0.3);
  });
});

describe('top leaderboard source channel', () => {
  it('reads a wallet row as crypto and a spreadsheet or pdf statement as receipt, as the table always did', () => {
    expect(sourceChannelOf({ cryptoWalletId: 'w', fileType: 'pdf' })).toBe('crypto');
    expect(sourceChannelOf({ cryptoWalletId: null, fileType: 'PDF' })).toBe('receipt');
    expect(sourceChannelOf({ cryptoWalletId: null, fileType: 'ofx' })).toBe('bank');
    expect(sourceChannelOf({ cryptoWalletId: null, fileType: null })).toBe('bank');
    expect(rowIdOf({ label: 'A B', sourceChannel: 'bank' })).toBe('bank:a b');
  });
});

describe('top leaderboard previous period', () => {
  it('is the same number of days ending the day before', () => {
    expect(previousRange('2026-03-01', '2026-03-31')).toEqual({
      from: '2026-01-29',
      to: '2026-02-28',
    });
    expect(previousRange('2026-03-10', '2026-03-10')).toEqual({
      from: '2026-03-09',
      to: '2026-03-09',
    });
  });
});

describe('top leaderboard comparison', () => {
  const totals = (total: number, operations: number) => ({
    total,
    statementTotal: total,
    receiptTotal: 0,
    operations,
  });

  it('rounds a money change and measures it against the size of the earlier total', () => {
    const comparison = compareTotals(totals(30.3, 3), totals(10.1, 1), 'EUR');
    expect(comparison.total).toEqual({ delta: 20.2, percentage: 200, trend: 'up' });
    expect(comparison.operations).toEqual({ delta: 2, percentage: 200, trend: 'up' });
  });

  it('does not flip the sign against a negative earlier total', () => {
    expect(compareTotals(totals(-1, 1), totals(-2, 1), 'EUR').total).toEqual({
      delta: 1,
      percentage: 50,
      trend: 'up',
    });
  });

  it('is flat at zero and 100 percent when there was nothing before', () => {
    expect(compareTotals(totals(0, 0), totals(0, 0), 'EUR').total.percentage).toBe(0);
    expect(compareTotals(totals(5, 1), totals(0, 0), 'EUR').total).toEqual({
      delta: 5,
      percentage: 100,
      trend: 'up',
    });
  });
});

describe('top leaderboard by tag', () => {
  const trip = { id: 'tag-trip', name: 'Team Trip' };
  const office = { id: 'tag-office', name: 'Office Move' };
  const two = entry({ id: 'tx-1', amount: 40 });
  const untagged = entry({ id: 'tx-2', amount: 7 });
  const link = (transactionId: string, tagId: string) => ({ transactionId, tagId });

  it('files a row under each tag it carries, drops an untagged one, and keeps the rows once', () => {
    const { entries, once } = expandByTag(
      [two, untagged],
      [link('tx-1', trip.id), link('tx-1', office.id), link('tx-1', trip.id)],
      [trip, office],
    );
    expect(entries.map(e => [e.label, e.amount])).toEqual([
      [trip.name, 40],
      [office.name, 40],
    ]);
    expect(once).toEqual([two]);
  });

  it('counts the total and operations once while each tag row carries its own sum', () => {
    const { entries, once } = expandByTag(
      [two, entry({ id: 'tx-3', amount: 5 })],
      [link('tx-1', trip.id), link('tx-1', office.id), link('tx-3', trip.id)],
      [trip, office],
    );
    const { rows, totals } = summarize(entries, 'EUR', false, once);
    expect(rows.map(row => [row.label, row.total, row.count])).toEqual([
      [trip.name, 45, 2],
      [office.name, 40, 1],
    ]);
    expect(totals).toMatchObject({ total: 45, operations: 2 });
    expect(rows.reduce((sum, row) => sum + row.total, 0)).toBe(85);
  });

  it('skips a link to a tag it has no name for', () => {
    expect(expandByTag([two], [link('tx-1', 'gone')], [trip])).toEqual({ entries: [], once: [] });
  });
});
