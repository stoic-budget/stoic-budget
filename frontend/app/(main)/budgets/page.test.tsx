// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import BudgetsPage from './page';

const remove = vi.hoisted(() => vi.fn());
vi.mock('@/app/hooks/useAttentionFocus', () => ({ useAttentionFocus: () => undefined }));
vi.mock('./hooks/useBudgetsPage', () => ({
  useBudgetsPage: () => ({ budgets: [{ id: 'b-1', name: 'Software' }], handleDelete: remove }),
}));
vi.mock('./components/BudgetsContent', () => ({
  BudgetsContent: ({ handleDelete }: { handleDelete: (id: string) => void }) => (
    <button type="button" onClick={() => handleDelete('b-1')}>
      trash
    </button>
  ),
}));

describe('BudgetsPage', () => {
  it('asks before a budget is deleted', () => {
    render(<BudgetsPage />);

    fireEvent.click(screen.getByText('trash'));

    expect(screen.getByText('Delete “Software”?')).toBeInTheDocument();
    expect(remove).not.toHaveBeenCalled();
  });
});
