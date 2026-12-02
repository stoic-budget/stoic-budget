// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const getMock = vi.hoisted(() => vi.fn());
const configOf = (destinationKind: 'local' | 'nextcloud') => ({
  id: 'cfg-1',
  destinationKind,
  destinationPath: 'backups',
  dailyTime: '03:00',
  timeZone: 'UTC',
  retentionCount: 7,
  enabled: true,
  lastSuccessfulAt: null,
  passwordConfigured: true,
});

vi.mock('@/app/lib/api', () => ({ default: { get: getMock } }));

import { DeleteWorkspaceModal } from './DeleteWorkspaceModal';

/** The owner may also remove the archives on their WebDAV destination (#1214). */
describe('DeleteWorkspaceModal', () => {
  const onDelete = vi.fn();
  const open = () =>
    render(
      <DeleteWorkspaceModal
        isOpen
        deleting={false}
        workspaceName="ACME Household"
        onClose={vi.fn()}
        onDelete={onDelete}
      />,
    );
  const confirm = () => {
    const input = screen.getByRole('dialog').querySelector('#delete-workspace-name') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'ACME Household' } });
    fireEvent.click(screen.getByRole('button', { name: /^delete$/i }));
  };

  beforeEach(() => {
    getMock.mockReset();
    onDelete.mockReset();
  });

  it('offers no remote option when backups stay on this server or are not set up', async () => {
    getMock.mockResolvedValue({ data: configOf('local') });
    open();

    await waitFor(() => expect(getMock).toHaveBeenCalledWith('/backups/config'));
    expect(screen.queryByLabelText('Also delete my remote backups')).toBeNull();
    confirm();
    expect(onDelete).toHaveBeenCalledWith({ deleteRemoteBackups: false });
  });

  it('offers it for a WebDAV destination, off by default, and says what goes', async () => {
    getMock.mockResolvedValue({ data: configOf('nextcloud') });
    open();

    const box = (await screen.findByLabelText('Also delete my remote backups')) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(screen.getByRole('dialog').textContent).toContain(
      "Only the backup archives this app wrote to this workspace's WebDAV folder are removed",
    );
    confirm();
    expect(onDelete).toHaveBeenLastCalledWith({ deleteRemoteBackups: false });

    fireEvent.click(box);
    expect(box.checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /^delete$/i }));
    expect(onDelete).toHaveBeenLastCalledWith({ deleteRemoteBackups: true });
  });

  it('does not offer it when the settings cannot be read', async () => {
    getMock.mockRejectedValue(new Error('offline'));
    open();

    await waitFor(() => expect(getMock).toHaveBeenCalled());
    expect(screen.queryByLabelText('Also delete my remote backups')).toBeNull();
  });
});
