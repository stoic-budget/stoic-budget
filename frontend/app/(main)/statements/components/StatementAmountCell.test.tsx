import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { hasNoRows, StatementAmountCell } from './StatementAmountCell';
import type { StatementListItem } from './StatementsListItem';

const statement = (over: Partial<StatementListItem> = {}): StatementListItem => ({
  id: 'statement-1',
  fileName: 'statement.pdf',
  status: 'completed',
  createdAt: '2026-10-01T00:00:00.000Z',
  bankName: 'other',
  fileType: 'pdf',
  ...over,
});

const cell = (item: StatementListItem, onTeach = vi.fn(), reviewFlagged = false) =>
  render(
    <StatementAmountCell
      statement={item}
      amountLabel="-12.50 USD"
      isReceipt={false}
      isProcessing={false}
      reviewFlagged={reviewFlagged}
      onTeach={onTeach}
    />,
  );

describe('StatementAmountCell', () => {
  it('shows the amount of a statement the parser read', () => {
    cell(statement());
    expect(screen.getByText('-12.50')).toBeTruthy();
    expect(screen.queryByTestId('statement-teach')).toBeNull();
  });

  it('shows no amount but Teach for a statement the parser could not read', () => {
    const onTeach = vi.fn();
    cell(
      statement({
        status: 'needs_review',
        parsingDetails: { validation: { passed: false, warnings: [], reasonCodes: ['balance_chain'] } },
      }),
      onTeach,
    );
    expect(screen.queryByText('-12.50')).toBeNull();
    fireEvent.click(screen.getByTestId('statement-teach'));
    expect(onTeach).toHaveBeenCalled();
  });

  it('shows no badge while the statement is read', () => {
    const { container } = cell(statement({ status: 'processing' }));
    expect(container.querySelector('.seneca-stmt-badge')).toBeNull();
  });

  it('badges an unreconciled statement only when the row does not already say To review', () => {
    const unreconciled = statement({ status: 'needs_review' });
    const { container, unmount } = cell(unreconciled);
    expect(container.querySelector('.seneca-stmt-badge--review')).toBeTruthy();
    unmount();

    const flagged = cell(unreconciled, vi.fn(), true);
    expect(flagged.container.querySelector('.seneca-stmt-badge--review')).toBeNull();
  });

});

describe('a file with no transactions', () => {
  const noRows = 'No transactions in this file';
  // A CSV with only its header line: the reader found nothing and dropped nothing.
  const headerOnly = (over: Partial<StatementListItem> = {}) =>
    statement({
      fileName: 'header-only.csv',
      fileType: 'csv',
      status: 'needs_review',
      parsingDetails: {
        transactionsFound: 0,
        droppedSamples: [],
        validation: { passed: false, warnings: [], reasonCodes: ['nothing_extracted'] },
      },
      ...over,
    });

  it('says so for a header-only CSV, in place of the amount and of Needs review', () => {
    const { container } = cell(headerOnly());
    expect(screen.getByText(noRows)).toBeTruthy();
    expect(screen.queryByText('-12.50')).toBeNull();
    expect(container.querySelector('.seneca-stmt-badge--review')).toBeNull();
  });

  it('keeps Needs review when rows were found and all rejected', () => {
    const rejected = headerOnly({
      parsingDetails: {
        // An older parse kept no samples of what it dropped: the reason code still says it.
        transactionsFound: 0,
        validation: { passed: false, warnings: [], reasonCodes: ['no_rows_kept'] },
      },
    });
    const { container } = cell(rejected);
    expect(screen.queryByText(noRows)).toBeNull();
    expect(container.querySelector('.seneca-stmt-badge--review')).toBeTruthy();
  });

  it('offers Teach, not the text, on a PDF nothing was read from', () => {
    cell(headerOnly({ fileName: 'statement.pdf', fileType: 'pdf' }));
    expect(screen.getByTestId('statement-teach')).toBeTruthy();
    expect(screen.queryByText(noRows)).toBeNull();
  });

  it('follows what the parse found, not the rows left after deleting them all', () => {
    const emptied = statement({
      fileType: 'csv',
      parsingDetails: { transactionsFound: 3, droppedSamples: [] },
    });
    cell({ ...emptied, totalTransactions: 0 } as StatementListItem);
    expect(screen.queryByText(noRows)).toBeNull();
    expect(screen.getByText('-12.50')).toBeTruthy();
  });

  it('follows what the parse found when every row turned out a duplicate', () => {
    // Rows are counted when read, before duplicates are set aside.
    const allCopies = statement({
      fileType: 'csv',
      parsingDetails: { transactionsFound: 2, droppedSamples: [] },
    });
    cell({ ...allCopies, totalTransactions: 0 } as StatementListItem);
    expect(screen.queryByText(noRows)).toBeNull();
  });

  it('says nothing while the file is read, after an error, or for a scanned receipt', () => {
    for (const over of [
      { status: 'processing' },
      { errorMessage: 'Could not read the file' },
      { source: 'scan' as const },
    ]) {
      expect(hasNoRows(headerOnly(over))).toBe(false);
      const { unmount } = cell(headerOnly(over));
      expect(screen.queryByText(noRows)).toBeNull();
      unmount();
    }
  });
});
