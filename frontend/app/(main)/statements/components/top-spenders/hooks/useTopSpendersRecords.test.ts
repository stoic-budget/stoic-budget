import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ReceiptDocument, Transaction } from '../../../types/statement-types';
import { DEFAULT_STATEMENT_FILTERS, type StatementFilters } from '../../filters/statement-filters';
import { useTopSpendersRecords } from './useTopSpendersRecords';

const STATEMENT = {
  id: 'st-bank',
  fileName: 'march.pdf',
  fileType: 'pdf',
  bankName: 'other',
  status: 'completed',
  totalDebit: 1200,
  totalCredit: 0,
  currency: 'EUR',
  createdAt: '2026-03-31',
  statementDateFrom: '2026-03-01',
  statementDateTo: '2026-03-31',
} as never;

const row = (id: string, debit: number, transactionDate = '2026-03-12'): Transaction => ({
  id,
  statementId: 'st-bank',
  debit,
  transactionDate,
  currency: 'EUR',
  isVerified: true,
});

const records = (
  transactions: Transaction[],
  receipts: ReceiptDocument[] = [],
  {
    statement = STATEMENT,
    activeFlowType = 'spend' as const,
    appliedFilters = DEFAULT_STATEMENT_FILTERS,
  }: {
    statement?: never;
    activeFlowType?: 'spend' | 'income';
    appliedFilters?: StatementFilters;
  } = {},
) =>
  renderHook(() =>
    useTopSpendersRecords({
      statements: [statement],
      transactions,
      receipts,
      workspaceCurrency: 'EUR',
      appliedFilters,
      searchInput: '',
      activeFlowType,
    }),
  ).result.current.flowFilteredRecords.map(record => [record.id, record.amount]);

const spend = (transactions: Transaction[], receipts: ReceiptDocument[] = []) =>
  records(transactions, receipts);

// One statement for 1 January – 31 March with 1,000 of spending in each month.
const QUARTER = {
  ...(STATEMENT as object),
  id: 'st-quarter',
  statementDateFrom: '2026-01-01',
  statementDateTo: '2026-03-31',
} as never;
const quarterRow = (id: string, transactionDate: string, debit: number, credit = 0) => ({
  ...row(id, debit, transactionDate),
  statementId: 'st-quarter',
  credit,
});
const QUARTER_ROWS = [
  quarterRow('jan', '2026-01-15', 1000),
  quarterRow('feb', '2026-02-15', 1000),
  quarterRow('mar', '2026-03-15', 1000),
];
const month = (from: string, to: string): StatementFilters => ({
  ...DEFAULT_STATEMENT_FILTERS,
  date: { mode: 'on', date: from, dateTo: to },
});
const amounts = (list: unknown[][]) => list.map(([, amount]) => amount);

describe('useTopSpendersRecords', () => {
  it('sums a statement from its confirmed spending rows, not the file total', () => {
    // 1,200 on the file: a 200 purchase and a 1,000 transfer, which keepConfirmed left out.
    expect(spend([row('purchase', 200)])).toEqual([['st-bank:2026-03:spend', 200]]);
  });

  it('leaves out a statement none of whose rows count yet', () => {
    expect(spend([])).toEqual([]);
  });

  it('counts a row with an approved receipt once, as the receipt', () => {
    const receipt = {
      id: 'rc-1',
      subject: 'ACME Store',
      sender: 'ACME Store',
      receivedAt: '2026-03-12',
      status: 'approved',
      transactionId: 'purchase',
      parsedData: { amount: 200, currency: 'EUR', vendor: 'ACME Store', date: '2026-03-12' },
    } as ReceiptDocument;

    expect(spend([row('purchase', 200)], [receipt])).toEqual([['rc-1', 200]]);
  });

  it('puts each month of a statement into that month, not the month it ends', () => {
    const opts = { statement: QUARTER };
    expect(
      amounts(
        records(QUARTER_ROWS, [], {
          ...opts,
          appliedFilters: month('2026-01-01', '2026-01-31'),
        }),
      ),
    ).toEqual([1000]);
    expect(
      amounts(
        records(QUARTER_ROWS, [], {
          ...opts,
          appliedFilters: month('2026-02-01', '2026-02-28'),
        }),
      ),
    ).toEqual([1000]);
    expect(
      amounts(
        records(QUARTER_ROWS, [], {
          ...opts,
          appliedFilters: month('2026-03-01', '2026-03-31'),
        }),
      ),
    ).toEqual([1000]);
  });

  it('shows the income of a statement that also has spending', () => {
    const rows = [...QUARTER_ROWS, quarterRow('salary', '2026-02-01', 0, 2500)];
    expect(amounts(records(rows, [], { statement: QUARTER, activeFlowType: 'income' }))).toEqual([
      2500,
    ]);
    expect(amounts(records(rows, [], { statement: QUARTER }))).toEqual([1000, 1000, 1000]);
  });
});
