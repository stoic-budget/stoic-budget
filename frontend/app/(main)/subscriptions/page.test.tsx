// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import SubscriptionsPage from './page';

const remove = vi.hoisted(() => vi.fn());
const save = vi.hoisted(() => vi.fn());
vi.mock('@/app/hooks/useAttentionFocus', () => ({ useAttentionFocus: () => undefined }));
vi.mock('./hooks/useReceiptPrefill', () => ({ useReceiptPrefill: () => undefined }));
vi.mock('./hooks/useSubscriptionsPage', () => ({
  useSubscriptionsPage: () => ({
    subscriptions: [{ id: 's-1', vendorName: 'ACME Music' }],
    handleDelete: remove,
    handleSave: save,
  }),
}));
vi.mock('./components/SubscriptionsContent', () => ({
  SubscriptionsContent: ({
    handleDelete,
    handleSave,
  }: {
    handleDelete: (id: string) => void;
    handleSave: () => Promise<void>;
  }) => (
    <>
      <button type="button" onClick={() => handleDelete('s-1')}>
        trash
      </button>
      <button type="button" onClick={() => void handleSave()}>
        save
      </button>
    </>
  ),
}));

describe('SubscriptionsPage', () => {
  it('asks before a subscription is deleted', () => {
    render(<SubscriptionsPage />);

    fireEvent.click(screen.getByText('trash'));

    expect(screen.getByText('Delete “ACME Music”?')).toBeInTheDocument();
    expect(remove).not.toHaveBeenCalled();
  });

  // #1369: a double click on Save sent two POSTs, the second answered 409.
  it('runs one save at a time', async () => {
    let finish: () => void = () => undefined;
    save.mockImplementation(() => new Promise<void>(resolve => (finish = resolve)));
    render(<SubscriptionsPage />);

    fireEvent.click(screen.getByText('save'));
    fireEvent.click(screen.getByText('save'));
    await act(async () => finish());

    expect(save).toHaveBeenCalledTimes(1);
  });
});
