// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setReceiptTrashCount } from './receipt-trash-count';
import { TrashEmptyState } from './TrashEmptyState';

vi.mock('next-themes', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }));
vi.mock('@/app/components/ui/EmptyStateIllustration', () => ({
  EmptyStateIllustration: () => <svg data-testid="illustration" />,
}));

describe('TrashEmptyState', () => {
  afterEach(() => {
    act(() => setReceiptTrashCount(0));
  });

  it('says the trash is empty when nothing is in it', () => {
    render(<TrashEmptyState title="Trash is empty" description="Deleted files appear here" />);
    expect(screen.getByText('Trash is empty')).toBeTruthy();
    expect(screen.getByText('Deleted files appear here')).toBeTruthy();
  });

  it('says nothing while only receipts are trashed (they are listed above), and again once they are gone', () => {
    act(() => setReceiptTrashCount(2));
    const { container } = render(
      <TrashEmptyState title="Trash is empty" description="Deleted files appear here" />,
    );
    expect(container.textContent).toBe('');

    act(() => setReceiptTrashCount(0));
    expect(screen.getByText('Trash is empty')).toBeTruthy();
  });
});
