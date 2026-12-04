// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import SubscriptionsPage from './page';

const remove = vi.hoisted(() => vi.fn());
vi.mock('@/app/hooks/useAttentionFocus', () => ({ useAttentionFocus: () => undefined }));
vi.mock('./hooks/useReceiptPrefill', () => ({ useReceiptPrefill: () => undefined }));
vi.mock('./hooks/useSubscriptionsPage', () => ({
  useSubscriptionsPage: () => ({
    subscriptions: [{ id: 's-1', vendorName: 'ACME Music' }],
    handleDelete: remove,
  }),
}));
vi.mock('./components/SubscriptionsContent', () => ({
  SubscriptionsContent: ({ handleDelete }: { handleDelete: (id: string) => void }) => (
    <button type="button" onClick={() => handleDelete('s-1')}>
      trash
    </button>
  ),
}));

describe('SubscriptionsPage', () => {
  it('asks before a subscription is deleted', () => {
    render(<SubscriptionsPage />);

    fireEvent.click(screen.getByText('trash'));

    expect(screen.getByText('Delete “ACME Music”?')).toBeInTheDocument();
    expect(remove).not.toHaveBeenCalled();
  });
});
