import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { tokens } from '@/lib/theme-tokens';
import { StatementsListItemMobile } from './StatementsListItemMobile';
import type { StatementListItem } from './statements-list-item.types';

const headerOnly: StatementListItem = {
  id: 'statement-1',
  fileName: 'header-only.csv',
  fileType: 'csv',
  status: 'needs_review',
  createdAt: '2026-10-01T00:00:00.000Z',
  bankName: 'other',
  totalTransactions: 0,
  parsingDetails: {
    totalLinesProcessed: 0,
    transactionsFound: 0,
    validation: { passed: false, warnings: [], reasonCodes: ['nothing_extracted'] },
  },
};

const row = (statement: StatementListItem) =>
  render(
    <StatementsListItemMobile
      statement={statement}
      isReceipt={false}
      previewSource="statement"
      c={tokens.color}
      merchantLabel="Other"
      amountLabel="0.00 EUR"
      dateLabel="1 Oct"
      isProcessing={false}
      hasError={false}
      danger={false}
      showAmountLoader={false}
      caption={null}
      selected={false}
      selectionDisabled
      onIconClick={vi.fn()}
      rowsToggle={null}
    />,
  );

describe('StatementsListItemMobile', () => {
  it('says a PDF is locked with a password, with no amount and no Teach', () => {
    row({
      ...headerOnly,
      fileName: 'statement.pdf',
      fileType: 'pdf',
      status: 'error',
      errorMessage: 'This PDF is locked with a password',
      parsingDetails: { passwordRequired: true },
    });
    expect(screen.getByText('Locked with a password')).toBeTruthy();
    expect(screen.getByText('Nothing read · upload a copy without the password')).toBeTruthy();
    expect(screen.queryByText('0.00 EUR')).toBeNull();
    expect(screen.queryByTestId('statement-teach')).toBeNull();
  });

  it('says a PDF is damaged, with no amount and no Teach', () => {
    row({
      ...headerOnly,
      fileName: 'statement.pdf',
      fileType: 'pdf',
      status: 'error',
      errorMessage: "This PDF is damaged and can't be read",
      parsingDetails: { fileDamaged: true },
    });
    expect(screen.getByText('File damaged')).toBeTruthy();
    expect(screen.getByText('Nothing read · download it again from your bank')).toBeTruthy();
    expect(screen.queryByText('0.00 EUR')).toBeNull();
    expect(screen.queryByTestId('statement-teach')).toBeNull();
  });

  it('says a header-only CSV had no transactions, with no amount beside it', () => {
    row(headerOnly);
    expect(screen.getByText('No transactions in this file')).toBeTruthy();
    expect(screen.queryByText('0.00 EUR')).toBeNull();
  });

  it('offers to choose columns, not an amount, for lines that were not understood', () => {
    row({
      ...headerOnly,
      parsingDetails: {
        totalLinesProcessed: 2,
        transactionsFound: 0,
        validation: { passed: false, warnings: [], reasonCodes: ['nothing_extracted'] },
      },
    });
    expect(screen.queryByText('No transactions in this file')).toBeNull();
    expect(screen.queryByText('0.00 EUR')).toBeNull();
    expect(screen.getByTestId('statement-choose-columns')).toBeTruthy();
  });
});
