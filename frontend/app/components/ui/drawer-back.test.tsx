// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { closeAllDrawers, DrawerShell } from './drawer-shell';

vi.mock('@/app/i18n', () => ({
  useIntlayer: () => new Proxy({}, { get: (_, key: string) => ({ value: key }) }),
}));

const PAGE = '/budgets';

/** The browser's Back, as jsdom runs it: the popstate arrives a moment later. */
async function pressBack(): Promise<void> {
  await act(async () => {
    window.history.back();
    await new Promise(resolve => setTimeout(resolve, 20));
  });
}

const drawerEntry = (): boolean =>
  Boolean(window.history.state && 'senecaDrawer' in window.history.state);

function Page({
  dirty = false,
  closeOnEscape = true,
  nested = false,
}: {
  dirty?: boolean;
  closeOnEscape?: boolean;
  nested?: boolean;
}) {
  const [open, setOpen] = useState(true);
  const [innerOpen, setInnerOpen] = useState(nested);
  return (
    <>
      <output data-testid="state">{open ? 'open' : 'closed'}</output>
      <DrawerShell
        isOpen={open}
        onClose={() => setOpen(false)}
        dirty={dirty}
        closeOnEscape={closeOnEscape}
      >
        Budget form
      </DrawerShell>
      <DrawerShell isOpen={open && innerOpen} onClose={() => setInnerOpen(false)}>
        Category picker
      </DrawerShell>
    </>
  );
}

describe('DrawerShell and the Back button', () => {
  afterEach(async () => {
    // Leave the history at the page, whatever a test left on top of it.
    cleanup();
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 20));
    });
    while (drawerEntry()) {
      await pressBack();
    }
  });

  it('closes the drawer on Back and stays on the page', async () => {
    window.history.replaceState(null, '', PAGE);
    render(<Page />);
    expect(drawerEntry()).toBe(true);

    await pressBack();

    expect(screen.getByTestId('state')).toHaveTextContent('closed');
    expect(window.location.pathname).toBe(PAGE);
    expect(drawerEntry()).toBe(false);
  });

  it('takes its entry off when closed another way, so the next Back leaves the page', async () => {
    window.history.replaceState(null, '', PAGE);
    const go = vi.spyOn(window.history, 'go');
    render(<Page />);

    fireEvent.click(screen.getByRole('button', { name: 'closeDrawer' }));
    await waitFor(() => expect(go).toHaveBeenCalledWith(-1));
    await waitFor(() => expect(drawerEntry()).toBe(false));
    expect(screen.getByTestId('state')).toHaveTextContent('closed');
    go.mockRestore();
  });

  it('closes only the drawer on top', async () => {
    window.history.replaceState(null, '', PAGE);
    render(<Page nested />);

    await pressBack();

    await waitFor(() => expect(screen.queryByText('Category picker')).toBeNull());
    expect(screen.getByText('Budget form')).toBeInTheDocument();
    expect(screen.getByTestId('state')).toHaveTextContent('open');
  });

  it('asks before dropping unsaved edits, and keeps them on "keep editing"', async () => {
    window.history.replaceState(null, '', PAGE);
    render(<Page dirty />);

    await pressBack();

    expect(screen.getByTestId('state')).toHaveTextContent('open');
    expect(screen.getByText('discardTitle')).toBeInTheDocument();
    // Its entry is back, so a second Back is caught too.
    expect(drawerEntry()).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'discardKeep' }));
    await waitFor(() => expect(screen.queryByText('discardTitle')).toBeNull());
    expect(screen.getByTestId('state')).toHaveTextContent('open');
  });

  it('closes the drawer once the edits are discarded', async () => {
    window.history.replaceState(null, '', PAGE);
    render(<Page dirty />);

    await pressBack();
    fireEvent.click(screen.getByRole('button', { name: 'discardConfirm' }));

    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('closed'));
    await waitFor(() => expect(drawerEntry()).toBe(false));
  });

  it('keeps a drawer that ignores Escape open on Back', async () => {
    window.history.replaceState(null, '', PAGE);
    render(<Page closeOnEscape={false} />);

    await pressBack();

    expect(screen.getByTestId('state')).toHaveTextContent('open');
    expect(screen.queryByText('discardTitle')).toBeNull();
  });

  it('does not go back when a shortcut closes every drawer to navigate', async () => {
    window.history.replaceState(null, '', PAGE);
    const go = vi.spyOn(window.history, 'go');
    render(<Page />);

    act(() => closeAllDrawers());
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 20));
    });

    expect(screen.getByTestId('state')).toHaveTextContent('closed');
    expect(go).not.toHaveBeenCalled();
    go.mockRestore();
  });

  it('does not go back when a link inside the drawer closes it on its way to another page', async () => {
    window.history.replaceState(null, '', PAGE);
    const go = vi.spyOn(window.history, 'go');
    function WithLink() {
      const [open, setOpen] = useState(true);
      return (
        <DrawerShell isOpen={open} onClose={() => setOpen(false)}>
          <a
            href="/goals"
            onClick={event => {
              event.preventDefault();
              setOpen(false);
            }}
          >
            Goals
          </a>
        </DrawerShell>
      );
    }
    render(<WithLink />);

    fireEvent.click(screen.getByRole('link', { name: 'Goals' }));
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 20));
    });

    expect(go).not.toHaveBeenCalled();
    go.mockRestore();
  });
});
