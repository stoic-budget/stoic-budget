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
  parsingDetails: {
    transactionsFound: 0,
    droppedSamples: [],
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
  it('says a header-only CSV had no transactions, with no amount beside it', () => {
    row(headerOnly);
    expect(screen.getByText('No transactions in this file')).toBeTruthy();
    expect(screen.queryByText('0.00 EUR')).toBeNull();
  });

  it('keeps the amount and Needs review when the rows were found and rejected', () => {
    row({
      ...headerOnly,
      parsingDetails: {
        transactionsFound: 0,
        droppedSamples: [{ reason: 'invalid date' }],
        validation: { passed: false, warnings: [], reasonCodes: ['no_rows_kept'] },
      },
    });
    expect(screen.queryByText('No transactions in this file')).toBeNull();
    expect(screen.getByText('0.00 EUR')).toBeTruthy();
  });
});
