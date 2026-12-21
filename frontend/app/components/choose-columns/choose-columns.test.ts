import { describe, expect, it } from 'vitest';
import { canChooseColumns } from './choose-columns';

const csv = (status: string, extra: Record<string, unknown> = {}) => ({
  status,
  fileType: 'csv',
  ...extra,
});
const held = (code: string, totalLinesProcessed = 3) =>
  csv('needs_review', {
    parsingDetails: { totalLinesProcessed, validation: { reasonCodes: [code] } },
    totalTransactions: 0,
  });

describe('canChooseColumns', () => {
  it('offers it for a CSV or Excel statement that failed or lost its rows to the columns', () => {
    expect(canChooseColumns(csv('error'))).toBe(true);
    expect(canChooseColumns({ ...csv('error'), fileType: 'xlsx' })).toBe(true);
    for (const code of ['nothing_extracted', 'no_rows_kept', 'rows_dropped', 'amount_sides']) {
      expect(canChooseColumns(held(code))).toBe(true);
    }
  });

  it('does not for a statement that read fine, or one held for something else', () => {
    expect(canChooseColumns(csv('completed'))).toBe(false);
    expect(canChooseColumns(held('balance_mismatch'))).toBe(false);
    expect(canChooseColumns(held('decimal_mark'))).toBe(false);
  });

  it('does not for an empty file, a PDF or a scan', () => {
    expect(canChooseColumns(held('nothing_extracted', 0))).toBe(false);
    expect(
      canChooseColumns(
        csv('error', { errorMessage: 'Excel file is empty or has no data rows' }),
      ),
    ).toBe(false);
    expect(canChooseColumns({ ...csv('error'), fileType: 'pdf' })).toBe(false);
    expect(canChooseColumns(csv('error', { source: 'scan' }))).toBe(false);
  });
});
