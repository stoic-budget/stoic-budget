import { describe, expect, it } from 'vitest';
import { DEFAULT_STATEMENT_FILTERS } from '../filters/statement-filters';
import { sortStatements } from './statements-view-documents';
import type { StatementsStatement as Statement } from './statementsViewTypes';

// Uploaded this month: a receipt from March, one from November, one with no date
// read, and a bank statement for October.
const receipt = (id: string, uploaded: string, date?: string) =>
  ({
    id,
    source: 'scan',
    status: 'completed',
    createdAt: uploaded,
    receivedAt: uploaded,
    parsedData: { vendor: 'ACME Store', amount: 12.5, ...(date ? { date } : {}) },
  }) as unknown as Statement;
const march = receipt('receipt-march', '2026-12-23T09:00:00.000Z', '2026-03-02');
const november = receipt('receipt-november', '2026-12-23T08:00:00.000Z', '2026-11-14');
const undated = receipt('receipt-undated', '2026-12-23T07:00:00.000Z');
const statement = {
  id: 'statement-october',
  status: 'parsed',
  createdAt: '2026-12-01T10:00:00.000Z',
  statementDateFrom: '2026-10-01',
  statementDateTo: '2026-10-31',
} as unknown as Statement;
const all = [march, november, undated, statement];
const ids = (rows: Statement[]) => rows.map(row => row.id);

describe('sortStatements', () => {
  it('puts every row under the Date header by the date it prints', () => {
    // Dec 23 (no date read: its upload day), Nov 14, Oct 31 (the statement's period end), Mar 2.
    expect(ids(sortStatements(all, 'desc', DEFAULT_STATEMENT_FILTERS))).toEqual([
      'receipt-undated',
      'receipt-november',
      'statement-october',
      'receipt-march',
    ]);
    expect(ids(sortStatements(all, 'asc', DEFAULT_STATEMENT_FILTERS))).toEqual([
      'receipt-march',
      'statement-october',
      'receipt-november',
      'receipt-undated',
    ]);
  });

  it('puts rows that print the same day by upload, the later first', () => {
    // All print Dec 21: a receipt dated that day and uploaded last, a statement with
    // no period read yet and a receipt with no date read, both uploaded earlier.
    // Local noon times, no zone: Dec 21 wherever the test runs.
    const datedLate = receipt('receipt-dated-late', '2026-12-21T12:30:00', '2026-12-21');
    const undatedEarly = receipt('receipt-undated-early', '2026-12-21T12:10:00');
    const noPeriod = {
      id: 'statement-no-period',
      status: 'processing',
      createdAt: '2026-12-21T12:20:00',
    } as unknown as Statement;
    const day = [undatedEarly, noPeriod, datedLate];

    for (const groupBy of [null, 'date'] as const) {
      const filters = { ...DEFAULT_STATEMENT_FILTERS, groupBy };
      expect(ids(sortStatements(day, 'desc', filters))).toEqual([
        'receipt-dated-late',
        'statement-no-period',
        'receipt-undated-early',
      ]);
    }
  });

  it('gives the same order with Group by → Date as without it', () => {
    for (const direction of ['desc', 'asc'] as const) {
      const plain = ids(sortStatements(all, direction, DEFAULT_STATEMENT_FILTERS));
      const grouped = ids(
        sortStatements(all, direction, { ...DEFAULT_STATEMENT_FILTERS, groupBy: 'date' }),
      );
      expect(grouped).toEqual(plain);
    }
  });

  it('groups receipts by the day they print, not the day they were uploaded', () => {
    const grouped = sortStatements([march, november, undated], 'desc', {
      ...DEFAULT_STATEMENT_FILTERS,
      groupBy: 'date',
    });
    expect(ids(grouped)).toEqual(['receipt-undated', 'receipt-november', 'receipt-march']);
  });

  it('orders receipts of one day by upload, the later one first', () => {
    const early = receipt('receipt-early', '2026-12-20T08:00:00.000Z', '2026-11-14');
    const late = receipt('receipt-late', '2026-12-22T08:00:00.000Z', '2026-11-14');
    expect(ids(sortStatements([early, late], 'desc', DEFAULT_STATEMENT_FILTERS))).toEqual([
      'receipt-late',
      'receipt-early',
    ]);
  });
});
