// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { budgetItem } from '@/app/test/fixtures/contracts';
import { renderWithQuery } from '@/app/test/query-wrapper';
import { normalizeBudgetItem } from '../hooks/useBudgetsPage';
import { BudgetCover } from './BudgetCover';

const post = vi.hoisted(() => vi.fn());
const del = vi.hoisted(() => vi.fn());
vi.mock('@/app/lib/api', () => ({ default: { post, delete: del } }));

const item = (overrides: Parameters<typeof budgetItem>[0]) =>
  normalizeBudgetItem(
    budgetItem({
      periodType: 'monthly',
      currency: 'USD',
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
      ...overrides,
    }),
  );
const dining = (extra = {}) =>
  item({ id: 'dining', name: 'Dining out', availableAmount: 300, spentAmount: 360, ...extra });
const clothing = item({ id: 'clothing', name: 'Clothing', availableAmount: 200, spentAmount: 120 });

describe('BudgetCover', () => {
  beforeEach(() => {
    post.mockReset().mockResolvedValue({});
    del.mockReset().mockResolvedValue({});
  });

  it('offers the overspend from a budget with room and sends it', async () => {
    renderWithQuery(<BudgetCover budget={dining()} peers={[dining(), clothing]} current />);
    fireEvent.click(screen.getByText('Cover from another budget'));

    // The amount starts at the overspend, which fits in the room the other budget has.
    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('60');
    fireEvent.click(screen.getByRole('button', { name: 'Cover' }));

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/budgets/dining/cover', {
        fromBudgetId: 'clothing',
        amount: 60,
      }),
    );
  });

  it('caps the suggested amount at what the other budget has left', () => {
    const tight = item({ id: 'tight', name: 'Tight', availableAmount: 200, spentAmount: 180 });
    renderWithQuery(<BudgetCover budget={dining()} peers={[dining(), tight]} current />);
    fireEvent.click(screen.getByText('Cover from another budget'));
    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('20');
  });

  it('is not offered when nothing is overspent, there is no room elsewhere, or it is a past month', () => {
    const fine = item({ id: 'fine', name: 'Fine', availableAmount: 300, spentAmount: 100 });
    const parts = [
      <BudgetCover key="a" budget={fine} peers={[fine, clothing]} current />,
      <BudgetCover key="b" budget={dining()} peers={[dining()]} current />,
      <BudgetCover key="c" budget={dining()} peers={[dining(), clothing]} current={false} />,
    ];
    for (const part of parts) {
      const { container } = renderWithQuery(part);
      expect(container.textContent).toBe('');
    }
  });

  it('says where the extra came from and takes it back', async () => {
    const covered = dining({
      availableAmount: 360,
      periodMoves: [{ id: 'move-1', end: '2026-12-31', amount: 60, peerId: 'clothing' }],
    });
    const { container } = renderWithQuery(
      <BudgetCover budget={covered} peers={[covered, clothing]} current />,
    );
    expect(container.textContent).toContain('moved here from Clothing for this period');

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(del).toHaveBeenCalledWith('/budgets/dining/cover/move-1'));
  });

  it('shows a move kept under the period end when the window ends sooner, but not the next period', () => {
    const covered = dining({
      periodEnd: '2026-12-20',
      periodMoves: [
        { id: 'move-1', end: '2026-12-31', amount: 60, peerId: 'clothing' },
        { id: 'move-2', end: '2027-01-31', amount: 99, peerId: 'clothing' },
      ],
    });
    const { container } = renderWithQuery(
      <BudgetCover budget={covered} peers={[covered, clothing]} current />,
    );
    expect(container.textContent).toContain('60 moved here');
    expect(container.textContent).not.toContain('99');
  });
});
