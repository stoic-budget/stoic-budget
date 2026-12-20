// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '@/app/test/query-wrapper';
import CreateExpenseDrawer from './CreateExpenseDrawer';

vi.mock('./ExpenseAccountField', () => ({ ExpenseAccountField: () => null }));
vi.mock('./RecentEntryChips', () => ({ RecentEntryChips: () => null }));
vi.mock('./ScanImportLinks', () => ({ ScanImportLinks: () => null }));
vi.mock('@/app/hooks/useIsMobile', () => ({ useIsMobile: () => false }));

const open = (statementUpload: boolean) =>
  renderWithQuery(
    <CreateExpenseDrawer
      open
      initialMode="scan"
      statementUpload={statementUpload}
      categories={[]}
      taxRates={[]}
      onClose={() => undefined}
      onSubmitScan={async () => undefined}
      onSubmitManual={async () => undefined}
    />,
  );

describe('CreateExpenseDrawer opened by "Upload statement"', () => {
  it('speaks of statements, not expenses or receipts', () => {
    open(true);

    // The title, the drop zone and the button.
    expect(screen.getAllByText('Upload statement')).toHaveLength(3);
    expect(screen.queryByText('Create expense')).toBeNull();
    expect(screen.queryByText('Upload receipts')).toBeNull();
    expect(screen.queryByText('Upload receipt')).toBeNull();
  });

  it('keeps its own copy on the manual tab', () => {
    open(true);
    fireEvent.click(screen.getByRole('button', { name: 'Manual' }));

    expect(screen.getByText('Create expense')).toBeTruthy();
  });

  it('keeps the expense copy from every other entry point', () => {
    open(false);

    expect(screen.getByText('Create expense')).toBeTruthy();
    expect(screen.getByText('Upload receipts')).toBeTruthy();
    expect(screen.queryByText('Upload statement')).toBeNull();
  });
});
