import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceTimeZoneSection } from './WorkspaceTimeZoneSection';

const saveMock = vi.hoisted(() => vi.fn(async () => undefined));
const stateMock = vi.hoisted(() => ({
  current: { zone: '', canEdit: true, saving: false, error: null, saved: false } as {
    zone: string;
    canEdit: boolean;
    saving: boolean;
    error: string | null;
    saved: boolean;
  },
}));

vi.mock('@/app/settings/profile/hooks/useWorkspaceTimeZone', () => ({
  useWorkspaceTimeZone: () => ({ ...stateMock.current, save: saveMock }),
}));

describe('WorkspaceTimeZoneSection', () => {
  beforeEach(() => {
    saveMock.mockClear();
    stateMock.current = { zone: '', canEdit: true, saving: false, error: null, saved: false };
  });

  it('shows that the workspace follows its owner while no zone is set', () => {
    render(<WorkspaceTimeZoneSection />);

    const trigger = screen.getByRole('button', { name: /Workspace time zone/ });
    expect(trigger).toHaveTextContent('Owner’s time zone');
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    expect(screen.getByText(/follows its owner’s time zone, or UTC/)).toBeInTheDocument();
  });

  it('names the saved zone with its offset', () => {
    stateMock.current.zone = 'Pacific/Kiritimati';
    render(<WorkspaceTimeZoneSection />);

    expect(screen.getByRole('button', { name: /Workspace time zone/ })).toHaveTextContent(
      /Pacific\/Kiritimati.*\+14:00/,
    );
    expect(screen.queryByText(/follows its owner/)).not.toBeInTheDocument();
  });

  it('searches the zones and saves the one picked', async () => {
    render(<WorkspaceTimeZoneSection />);
    fireEvent.click(screen.getByRole('button', { name: /Workspace time zone/ }));

    fireEvent.change(screen.getByPlaceholderText('Time zone'), { target: { value: 'kiritimati' } });
    expect(screen.queryByText(/Europe\/Berlin/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByText(/Pacific\/Kiritimati/));

    await waitFor(() => expect(saveMock).toHaveBeenCalledWith('Pacific/Kiritimati'));
  });

  it('clears the zone with the owner’s option', async () => {
    stateMock.current.zone = 'Europe/Berlin';
    render(<WorkspaceTimeZoneSection />);
    fireEvent.click(screen.getByRole('button', { name: /Workspace time zone/ }));

    fireEvent.click(screen.getByText('Owner’s time zone'));

    await waitFor(() => expect(saveMock).toHaveBeenCalledWith(''));
  });

  it('does not save the zone it already has', () => {
    stateMock.current.zone = 'Europe/Berlin';
    render(<WorkspaceTimeZoneSection />);
    fireEvent.click(screen.getByRole('button', { name: /Workspace time zone/ }));

    // The trigger names the zone too: the drawer's entry is the last of them.
    fireEvent.click(screen.getAllByText(/^Europe\/Berlin/).at(-1) as HTMLElement);

    expect(saveMock).not.toHaveBeenCalled();
  });

  it('is read-only for a member who cannot edit settings', () => {
    stateMock.current.canEdit = false;
    render(<WorkspaceTimeZoneSection />);

    expect(screen.getByRole('button', { name: /Workspace time zone/ })).toBeDisabled();
  });

  it('shows a failed save and a saved one', () => {
    stateMock.current.error = 'Could not save the time zone.';
    const { rerender } = render(<WorkspaceTimeZoneSection />);
    expect(screen.getByText('Could not save the time zone.')).toBeInTheDocument();

    stateMock.current = { ...stateMock.current, error: null, saved: true };
    rerender(<WorkspaceTimeZoneSection />);
    expect(screen.getByText('Time zone saved.')).toBeInTheDocument();
  });
});
