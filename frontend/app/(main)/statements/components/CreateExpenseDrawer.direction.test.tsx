// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CreateExpenseDrawer from './CreateExpenseDrawer';

const income = vi.hoisted(() => vi.fn());

vi.mock('./RecentEntryChips', () => ({ RecentEntryChips: () => null }));
vi.mock('./ExpenseAccountField', () => ({ ExpenseAccountField: () => null }));
vi.mock('./ScanImportLinks', () => ({ ScanImportLinks: () => null }));
vi.mock('@mui/x-date-pickers/DatePicker', () => ({
  DatePicker: () => <input aria-label="Date" readOnly />,
}));
vi.mock('@/app/hooks/useIsMobile', () => ({ useIsMobile: () => false }));
vi.mock('@/app/lib/query-fn-schema', async importOriginal => ({
  ...(await importOriginal<typeof import('@/app/lib/query-fn-schema')>()),
  apiQueryDecoded: income,
}));

const props = {
  open: true,
  initialMode: 'manual' as const,
  categories: [],
  taxRates: [],
  onClose: () => undefined,
  onSubmitScan: async () => undefined,
  onSubmitManual: async () => undefined,
};

describe('CreateExpenseDrawer money in', () => {
  beforeEach(() => {
    income.mockReset().mockResolvedValue([]);
  });

  it('starts with money out, and money in renames the drawer and asks for income categories', async () => {
    render(<CreateExpenseDrawer {...props} />);
    const out = screen.getByRole('tab', { name: 'Money out' });
    expect(out.getAttribute('aria-selected')).toBe('true');
    expect(income).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('tab', { name: 'Money in' }));

    expect(await screen.findByText('Add money in')).toBeTruthy();
    expect(screen.queryByText(/expense/)).toBeNull();
    await waitFor(() =>
      expect(income).toHaveBeenCalledWith(
        expect.objectContaining({ url: '/categories', params: { type: 'income' } }),
      ),
    );
  });

  it('goes back to money out when the drawer is opened again', () => {
    const { rerender } = render(<CreateExpenseDrawer {...props} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Money in' }));
    rerender(<CreateExpenseDrawer {...props} open={false} />);
    rerender(<CreateExpenseDrawer {...props} open />);
    expect(screen.getByRole('tab', { name: 'Money out' }).getAttribute('aria-selected')).toBe('true');
  });

  it('clears the chosen category when the direction changes, so a spending one is not carried over', async () => {
    const categories = [{ id: 'food', name: 'Food' }];
    render(<CreateExpenseDrawer {...props} categories={categories} />);
    fireEvent.change(document.getElementById('expense-manual-amount') as HTMLInputElement, {
      target: { value: '20' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(await screen.findByText('Select category…'));
    fireEvent.click(await screen.findByText('Food'));
    expect(await screen.findByText('Food')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Money in' }));

    await waitFor(() => expect(screen.queryByText('Food')).toBeNull());
  });
});
