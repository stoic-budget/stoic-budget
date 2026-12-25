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

  // #1819 review: the router put the page back where it was when the user last left it.
  it('tells the page entry where the page is, so closing does not scroll it elsewhere', async () => {
    window.history.replaceState({ __vinext_scrollY: 112 }, '', PAGE);
    const scrollY = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(473);
    render(<Page />);

    await pressBack();

    expect(screen.getByTestId('state')).toHaveTextContent('closed');
    expect(window.history.state).toMatchObject({ __vinext_scrollY: 473 });
    scrollY.mockRestore();
  });

  it('answers the question with "keep editing" on a second Back, instead of asking again', async () => {
    window.history.replaceState(null, '', PAGE);
    render(<Page dirty />);

    await pressBack();
    expect(screen.getByText('discardTitle')).toBeInTheDocument();
    await pressBack();

    await waitFor(() => expect(screen.queryByText('discardTitle')).toBeNull());
    expect(screen.getByTestId('state')).toHaveTextContent('open');
    expect(drawerEntry()).toBe(true);
  });

  it('leaves the drawer open when Back lands on its own entry (an address changed inside it)', async () => {
    window.history.replaceState(null, '', PAGE);
    render(<Page />);
    act(() => window.history.pushState({ tab: 'limits' }, '', `${PAGE}?tab=limits`));

    await pressBack();

    expect(screen.getByTestId('state')).toHaveTextContent('open');
    expect(drawerEntry()).toBe(true);
  });

  // #1979 review: "Reset filters" replaced the address while the drawer was open,
  // and closing the drawer brought the filter back.
  describe('an address the page replaced while the drawer was open', () => {
    const FILTERED = `${PAGE}?missingCategory=true`;
    /** `router.replace` keeps the entry's state (and so its drawer marker). */
    const routerReplace = (href: string) =>
      act(() => window.history.replaceState({ ...window.history.state }, '', href));
    const address = () => `${window.location.pathname}${window.location.search}`;

    it('stays when the drawer is closed with its arrow', async () => {
      window.history.replaceState(null, '', FILTERED);
      render(<Page />);
      routerReplace(PAGE);

      fireEvent.click(screen.getByRole('button', { name: 'closeDrawer' }));
      await waitFor(() => expect(drawerEntry()).toBe(false));
      await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 20));
      });

      expect(screen.getByTestId('state')).toHaveTextContent('closed');
      expect(address()).toBe(PAGE);
    });

    it('stays when the drawer is closed with Back', async () => {
      window.history.replaceState(null, '', FILTERED);
      render(<Page />);
      routerReplace(PAGE);

      await pressBack();

      expect(screen.getByTestId('state')).toHaveTextContent('closed');
      expect(drawerEntry()).toBe(false);
      expect(address()).toBe(PAGE);
    });

    it('stays when Back asks about unsaved edits, and after they are discarded', async () => {
      window.history.replaceState(null, '', FILTERED);
      render(<Page dirty />);
      routerReplace(PAGE);

      await pressBack();
      expect(screen.getByText('discardTitle')).toBeInTheDocument();
      expect(drawerEntry()).toBe(true);
      expect(address()).toBe(PAGE);

      fireEvent.click(screen.getByRole('button', { name: 'discardConfirm' }));
      await waitFor(() => expect(drawerEntry()).toBe(false));
      await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 20));
      });
      expect(address()).toBe(PAGE);
    });

    it('does not go back when the replace took the page to another path', async () => {
      window.history.replaceState(null, '', FILTERED);
      const go = vi.spyOn(window.history, 'go');
      render(<Page />);
      routerReplace('/goals');

      fireEvent.click(screen.getByRole('button', { name: 'closeDrawer' }));
      await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 20));
      });

      expect(go).not.toHaveBeenCalled();
      expect(address()).toBe('/goals');
      go.mockRestore();
    });
  });

  it('turns the entry of a closed drawer back into the page when Forward lands on it', async () => {
    window.history.replaceState(null, '', PAGE);
    render(<Page />);
    await pressBack();
    expect(screen.getByTestId('state')).toHaveTextContent('closed');

    await act(async () => {
      window.history.forward();
      await new Promise(resolve => setTimeout(resolve, 20));
    });

    expect(window.location.pathname).toBe(PAGE);
    expect(drawerEntry()).toBe(false);
  });

  it.each([
    ['a Ctrl-click', { ctrlKey: true }, '/goals', undefined],
    ['a link to a new tab', {}, '/goals', '_blank'],
    ['a mailto: link', {}, 'mailto:member-1@example.com', undefined],
  ])('still takes its entry off after %s, which leaves the page where it is', async (_name, click, href, target) => {
    window.history.replaceState(null, '', PAGE);
    const go = vi.spyOn(window.history, 'go');
    render(<Page />);
    const link = document.createElement('a');
    link.href = href;
    if (target) link.target = target;
    link.textContent = 'Elsewhere';
    link.addEventListener('click', event => event.preventDefault());
    screen.getByText('Budget form').appendChild(link);

    fireEvent.click(link, click);
    fireEvent.click(screen.getByRole('button', { name: 'closeDrawer' }));

    await waitFor(() => expect(go).toHaveBeenCalledWith(-1));
    go.mockRestore();
  });
});
