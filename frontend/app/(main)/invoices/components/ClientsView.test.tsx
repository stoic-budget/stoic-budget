// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  email: { current: '' },
}));

vi.mock('react-hot-toast', () => ({ default: { success: mocks.success, error: mocks.error } }));
vi.mock('@/app/lib/invoices-api', () => ({
  clientsApi: {
    list: mocks.list,
    create: mocks.create,
    update: mocks.update,
    delete: mocks.delete,
  },
}));
vi.mock('@/app/contexts/WorkspaceContext', () => ({
  useWorkspace: () => ({ currentWorkspace: { currency: 'EUR' } }),
}));
vi.mock('@/app/components/ui/breadcrumbs', () => ({ Breadcrumbs: () => null }));
// The drawer's own fields are not under test: it hands the view a payload.
vi.mock('./ClientDrawer', () => ({
  ClientDrawer: ({ open, onSubmit }: { open: boolean; onSubmit: (value: unknown) => void }) =>
    open ? (
      <button type="button" onClick={() => onSubmit({ name: 'ACME', email: mocks.email.current })}>
        submit-client
      </button>
    ) : null,
}));

import { ClientsView } from './ClientsView';

const client = { id: 'client-1', name: 'ACME', email: null, currency: 'EUR' };

describe('ClientsView messages', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.email.current = '';
    mocks.list.mockResolvedValue([client]);
    mocks.create.mockResolvedValue(client);
    mocks.update.mockResolvedValue(client);
    mocks.delete.mockResolvedValue(undefined);
  });

  it('speaks of a client, not an invoice', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<ClientsView />);
    await screen.findByText('ACME');

    fireEvent.click(screen.getByRole('button', { name: /new client/i }));
    fireEvent.click(screen.getByText('submit-client'));
    await waitFor(() => expect(mocks.success).toHaveBeenLastCalledWith('Client created'));

    await screen.findByText('ACME');
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByText('submit-client'));
    await waitFor(() => expect(mocks.success).toHaveBeenLastCalledWith('Client updated'));

    await screen.findByText('ACME');
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(mocks.success).toHaveBeenLastCalledWith('Client deleted'));
  });

  it('names a wrong e-mail instead of sending it', async () => {
    mocks.email.current = 'not-an-email';
    render(<ClientsView />);
    await screen.findByText('ACME');

    fireEvent.click(screen.getByRole('button', { name: /new client/i }));
    fireEvent.click(screen.getByText('submit-client'));

    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith('Enter a valid e-mail address'));
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
