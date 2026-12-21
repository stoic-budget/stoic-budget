// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { TransactionTotals } from '@/app/lib/contracts';
import { renderWithQuery } from '@/app/test/query-wrapper';
import { TransactionTotalsLine } from './TransactionTotalsLine';

vi.mock('@/app/contexts/WorkspaceContext', () => ({
  useWorkspace: () => ({ currentWorkspace: { id: 'w1', currency: 'EUR' } }),
}));

const totals = (over: Partial<TransactionTotals>): TransactionTotals => ({
  rows: 12,
  transfers: 0,
  unconfirmed: 0,
  excluded: 0,
  movedToOwn: [],
  currencies: [],
  ...over,
});

describe('TransactionTotalsLine', () => {
  it('splits spending and income, one figure per currency, never converted', () => {
    renderWithQuery(
      <TransactionTotalsLine
        lead="12 selected"
        totals={totals({
          currencies: [
            { currency: 'EUR', spending: 431.2, income: 50 },
            { currency: 'USD', spending: 80, income: 0 },
          ],
        })}
      />,
    );
    const line = screen.getByText(/12 selected/).textContent ?? '';
    expect(line).toContain('−€431.20');
    expect(line).toContain('−$80.00');
    expect(line).toContain('+€50.00');
    expect(line).toMatch(/spending/);
    expect(line).toMatch(/income/);
  });

  it('names the rows the figures leave out', () => {
    renderWithQuery(
      <TransactionTotalsLine
        lead="3 selected"
        totals={totals({ transfers: 3, unconfirmed: 1, excluded: 2 })}
      />,
    );
    const line = screen.getByText(/3 selected/).textContent ?? '';
    expect(line).toContain('Transfers not counted: 3');
    expect(line).toContain('Not confirmed yet: 1');
    expect(line).toContain('Left out of budgets: 2');
  });

  it('names the money moved to own accounts instead of dropping it', () => {
    renderWithQuery(
      <TransactionTotalsLine
        lead="9 rows"
        totals={totals({ movedToOwn: [{ currency: 'EUR', amount: 150 }] })}
      />,
    );
    expect(screen.getByText(/9 rows/).textContent).toContain('Moved to own accounts: €150.00');
  });

  it('shows only the lead until the totals arrive', () => {
    renderWithQuery(<TransactionTotalsLine lead="2 selected" totals={undefined} />);
    expect(screen.getByText('2 selected')).toBeTruthy();
  });
});
