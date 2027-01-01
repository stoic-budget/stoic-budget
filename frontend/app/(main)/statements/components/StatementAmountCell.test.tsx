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
  it('says a receipt has no amount read, in words and not as a red dash', () => {
    const receipt = statement({ source: 'scan', fileType: 'receipt', fileName: 'ACME Store' });
    render(
      <StatementAmountCell
        statement={receipt}
        amountLabel="-"
        isReceipt
        isProcessing={false}
        onTeach={vi.fn()}
      />,
    );
    const missing = screen.getByTestId('statement-amount-missing');
    expect(missing.textContent).toBe('\u2014 · amount not read');
    expect(screen.queryByText('-')).toBeNull();
  });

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

  it('says a PDF is locked with a password and what to do, not "Error", and offers no Teach', () => {
    const { container } = cell(
      statement({
        status: 'error',
        errorMessage: 'This PDF is locked with a password',
        parsingDetails: { passwordRequired: true },
      }),
    );
    expect(screen.getByText('Locked with a password')).toBeTruthy();
    expect(screen.getByText('Nothing read · upload a copy without the password')).toBeTruthy();
    expect(screen.queryByText('Error')).toBeNull();
    expect(screen.queryByText('-12.50')).toBeNull();
    expect(screen.queryByTestId('statement-teach')).toBeNull();
    expect(container.querySelector('.seneca-stmt-badge--error')).toBeTruthy();
  });

  it('says a damaged PDF is damaged and what to do, not "Error", and offers no Teach', () => {
    const { container } = cell(
      statement({
        status: 'error',
        errorMessage: "This PDF is damaged and can't be read",
        parsingDetails: { fileDamaged: true },
      }),
    );
    expect(screen.getByText('File damaged')).toBeTruthy();
    expect(screen.getByText('Nothing read · download it again from your bank')).toBeTruthy();
    expect(screen.queryByText('Error')).toBeNull();
    expect(screen.queryByText('-12.50')).toBeNull();
    expect(screen.queryByTestId('statement-teach')).toBeNull();
    expect(container.querySelector('.seneca-stmt-badge--error')).toBeTruthy();
  });

  it('says a whole PDF nothing here opens can\'t be read, and how to get one that reads', () => {
    cell(
      statement({
        status: 'error',
        errorMessage: "This PDF can't be read here",
        parsingDetails: { fileUnreadable: true },
      }),
    );
    expect(screen.getByText("PDF can't be read")).toBeTruthy();
    expect(
      screen.getByText('Nothing read · open it in another PDF viewer, such as Firefox, print it to a new PDF and upload that'),
    ).toBeTruthy();
    expect(screen.queryByText('File damaged')).toBeNull();
    expect(screen.queryByText('-12.50')).toBeNull();
    expect(screen.queryByTestId('statement-teach')).toBeNull();
  });
});

describe('a file with no transactions', () => {
  const noRows = 'No transactions in this file';
  // A CSV with only its header line: no data line under it, no row in the statement.
  const headerOnly = (over: Partial<StatementListItem> = {}) =>
    statement({
      fileName: 'header-only.csv',
      fileType: 'csv',
      status: 'needs_review',
      totalTransactions: 0,
      parsingDetails: {
        totalLinesProcessed: 0,
        transactionsFound: 0,
        validation: { passed: false, warnings: [], reasonCodes: ['nothing_extracted'] },
      },
      ...over,
    });
  // `Foo,Bar,Baz` and two lines the reader did not understand: the same parse
  // result as a header-only file, but the file is not empty.
  const unknownHeader = headerOnly({
    fileName: 'unknown-header.csv',
    parsingDetails: {
      totalLinesProcessed: 2,
      transactionsFound: 0,
      validation: { passed: false, warnings: [], reasonCodes: ['nothing_extracted'] },
    },
  });

  it('says so for a header-only CSV, in place of the amount and of Needs review', () => {
    const { container } = cell(headerOnly());
    expect(screen.getByText(noRows)).toBeTruthy();
    expect(screen.queryByText('-12.50')).toBeNull();
    expect(container.querySelector('.seneca-stmt-badge--review')).toBeNull();
  });

  it('keeps Needs review for a file whose lines were not understood', () => {
    const { container } = cell(unknownHeader);
    expect(screen.queryByText(noRows)).toBeNull();
    expect(container.querySelector('.seneca-stmt-badge--review')).toBeTruthy();
  });

  it('keeps Needs review for a one-line CSV whose only line was taken for a header', () => {
    // `02.03.2026,ACME Store,-12.50`: no header recognised, so the line counts.
    const oneLine = headerOnly({
      fileName: 'one-line.csv',
      parsingDetails: {
        totalLinesProcessed: 1,
        transactionsFound: 0,
        validation: { passed: false, warnings: [], reasonCodes: ['nothing_extracted'] },
      },
    });
    const { container } = cell(oneLine);
    expect(screen.queryByText(noRows)).toBeNull();
    expect(container.querySelector('.seneca-stmt-badge--review')).toBeTruthy();
  });

  it('shows the amount once a row was added by hand to a header-only file', () => {
    cell(headerOnly({ totalTransactions: 1 }));
    expect(screen.queryByText(noRows)).toBeNull();
    expect(screen.getByText('-12.50')).toBeTruthy();
  });

  it('keeps Needs review when the file was read before data lines were counted', () => {
    const older = headerOnly({
      parsingDetails: { transactionsFound: 0, validation: { passed: false, warnings: [], reasonCodes: ['nothing_extracted'] } },
    });
    expect(hasNoRows(older)).toBe(false);
  });

  it('keeps the amount when every row of a read file was deleted', () => {
    cell(headerOnly({ status: 'completed', parsingDetails: { totalLinesProcessed: 3, transactionsFound: 3 } }));
    expect(screen.queryByText(noRows)).toBeNull();
    expect(screen.getByText('-12.50')).toBeTruthy();
  });

  it('never on a PDF, failed or read', () => {
    cell(headerOnly({ fileName: 'statement.pdf', fileType: 'pdf' }));
    expect(screen.queryByText(noRows)).toBeNull();
    expect(hasNoRows(headerOnly({ fileType: 'pdf', status: 'completed' }))).toBe(false);
  });

  it('says nothing while the file is read, after an error, or for a scanned receipt', () => {
    expect(hasNoRows(headerOnly())).toBe(true);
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

  it('names the currencies of a statement that has no single total', () => {
    render(
      <StatementAmountCell
        statement={statement({
          fileType: 'csv',
          transactionSummary: { currencies: ['CAD', 'USD'] },
        })}
        amountLabel={'\u2014'}
        isReceipt={false}
        isProcessing={false}
        onTeach={vi.fn()}
      />,
    );
    expect(screen.getByText(/CAD and USD/).textContent).toContain('no single total');
  });

  it('keeps a bare dash when no currencies are known', () => {
    render(
      <StatementAmountCell
        statement={statement({ fileType: 'csv' })}
        amountLabel={'\u2014'}
        isReceipt={false}
        isProcessing={false}
        onTeach={vi.fn()}
      />,
    );
    expect(screen.getByText('\u2014')).toBeTruthy();
  });

  it('says the balance did not add up only when that is why it needs review', () => {
    const held = (reasonCodes: string[]) =>
      statement({
        status: 'needs_review',
        parsingDetails: { validation: { passed: false, warnings: [], reasonCodes } },
      });
    const { unmount } = cell(held(['balance_mismatch']));
    expect(screen.getByText(/Balance didn't add up/).textContent).toContain('not counted yet');
    unmount();

    cell(held(['mixed_currencies']));
    expect(screen.queryByText(/Balance didn't add up/)).toBeNull();
  });
});
