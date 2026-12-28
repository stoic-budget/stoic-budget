'use client';

import { useEffect, useId, useRef, useState } from 'react';

/**
 * The browser's (and the phone's) Back closes the drawer on top instead of
 * leaving the page. Each open drawer adds a history entry at the same address;
 * Back takes it off and the drawer closes. A drawer closed any other way (its
 * X, Escape, Save) takes its entry off itself, so Back afterwards leaves the
 * page as before. With unsaved edits, Back asks first. An address the page
 * replaced while a drawer was open (a filter reset) stays when it closes.
 */

const MARKER = 'senecaDrawer';

/** `href`: the entry's address, which the page may replace while it is on top. */
type Pushed = { id: string; leaving: boolean; href: string };
type OpenDrawer = { id: string; onBack: () => void };

/** This app's drawer entries on top of the history, oldest first. */
const pushed: Pushed[] = [];
/** Drawers on screen in the order they opened. */
const open: OpenDrawer[] = [];
/** Pops this file caused with `history.go`, so they close nothing. */
let ownPops = 0;
/** The address the page had before `history.go` took it back to an older one. */
let carry: string | null = null;
/** The address of the entry under the first drawer's. */
let pageHref = '';
let syncQueued = false;
let listening = false;

const markerOf = (state: unknown): unknown =>
  state && typeof state === 'object' ? (state as Record<string, unknown>)[MARKER] : undefined;

const recordOf = (state: unknown): Record<string, unknown> =>
  state && typeof state === 'object' ? { ...(state as Record<string, unknown>) } : {};

const pathOf = (href: string): string => new URL(href, window.location.href).pathname;

/**
 * Back (or our own `history.go`) landed on an entry that still has the address
 * the page had before it replaced it while a drawer was open. That entry takes
 * the newer address, so the reset filter does not come back. Written as a
 * plain `replaceState` (no router keys of its own), which the router follows.
 */
function carryAddress(href: string): void {
  if (href === window.location.href || pathOf(href) !== window.location.pathname) {
    return;
  }
  const { [MARKER]: marker, __vinext_scrollX, __vinext_scrollY } = recordOf(window.history.state);
  const kept = Object.entries({ [MARKER]: marker, __vinext_scrollX, __vinext_scrollY });
  window.history.replaceState(
    Object.fromEntries(kept.filter(([, value]) => value !== undefined)),
    '',
    href,
  );
}

/** Keeps the top entry's address when the page replaces it (`router.replace`). */
function watchReplaces(): void {
  const replace = window.history.replaceState;
  window.history.replaceState = function replaceState(...args) {
    replace.apply(window.history, args);
    const top = pushed.at(-1);
    if (top && markerOf(window.history.state) === top.id) {
      top.href = window.location.href;
    }
  };
}

function push(id: string): void {
  // The router puts the page back where its entry says when the drawer's entry
  // comes off; that is where the page was when the router last left it, so the
  // entry learns where it is now (under the router's own keys).
  window.history.replaceState(
    {
      ...recordOf(window.history.state),
      __vinext_scrollX: window.scrollX,
      __vinext_scrollY: window.scrollY,
    },
    '',
  );
  if (pushed.length === 0) {
    pageHref = window.location.href;
  }
  pushed.push({ id, leaving: false, href: window.location.href });
  window.history.pushState({ [MARKER]: id }, '');
}

function onPopState(event: PopStateEvent): void {
  if (ownPops > 0) {
    ownPops -= 1;
    if (ownPops === 0 && carry !== null) {
      carryAddress(carry);
      carry = null;
    }
    return;
  }
  // Where Back (or a long-press several steps back) landed among our entries.
  const marker = markerOf(event.state);
  const landed = pushed.findIndex(entry => entry.id === marker);
  const left = pushed.at(-1);
  pushed.length = landed + 1;
  // Back onto an entry under the drawer's that still has the address it had then.
  const under = landed === -1 ? pageHref : pushed[landed].href;
  if (left && left !== pushed.at(-1) && window.location.href === under) {
    carryAddress(left.href);
  }
  if (marker !== undefined && landed === -1) {
    // Forward onto the entry of a drawer that is gone: from now on it is the page's.
    const page = Object.entries(recordOf(event.state)).filter(([key]) => key !== MARKER);
    window.history.replaceState(Object.fromEntries(page), '');
  }
  const top = open.at(-1);
  if (top && !pushed.some(entry => entry.id === top.id)) {
    top.onBack();
  }
}

/**
 * After drawers closed on their own, their entries come off in one step. Not
 * when the page has moved on (a link in the drawer, a shortcut): going back
 * then would undo the navigation, so the entries are forgotten instead.
 */
function syncHistory(): void {
  syncQueued = false;
  const stillOpen = new Set(open.map(drawer => drawer.id));
  let steps = 0;
  let leaving = false;
  while (pushed.length > 0 && !stillOpen.has(pushed[pushed.length - 1].id)) {
    leaving ||= pushed[pushed.length - 1].leaving;
    pushed.pop();
    steps += 1;
  }
  if (steps === 0 || leaving || markerOf(window.history.state) === undefined) {
    return;
  }
  // The page replaced its address while the drawer was open: the entry under
  // it takes the new one. On another page by now, the drawer led there.
  const here = window.location.href;
  if (pathOf(here) !== pathOf(pushed.at(-1)?.href ?? pageHref)) {
    return;
  }
  carry = here;
  ownPops += 1;
  window.history.go(-steps);
}

/** Called before a shortcut, a palette jump or a link in a drawer navigates away. */
export function leaveDrawerHistory(): void {
  for (const entry of pushed) {
    entry.leaving = true;
  }
}

export interface DrawerBack {
  /** Back arrived with unsaved edits: the drawer asks whether to drop them. */
  asking: boolean;
  keepEditing: () => void;
  discard: () => void;
}

export function useBackClosesDrawer({
  isOpen,
  canClose,
  dirty,
  onClose,
}: {
  isOpen: boolean;
  /** A drawer that ignores Escape ignores Back too: it stays open. */
  canClose: boolean;
  dirty: boolean;
  onClose: () => void;
}): DrawerBack {
  const id = useId();
  const [asking, setAsking] = useState(false);
  const latest = useRef({ canClose, dirty, onClose, asking });
  useEffect(() => {
    latest.current = { canClose, dirty, onClose, asking };
  });

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const drawer: OpenDrawer = {
      id,
      onBack: () => {
        const now = latest.current;
        if (now.canClose && !now.dirty) {
          now.onClose();
          return;
        }
        // Stays open: its entry goes back, so the next Back is caught again.
        push(id);
        // Back on the question answers it as "Keep editing"; it never asks twice.
        setAsking(now.canClose && !now.asking);
      },
    };
    // Stays for good: the pop that takes off the last drawer's entry comes after it closed.
    if (!listening) {
      listening = true;
      window.addEventListener('popstate', onPopState);
      watchReplaces();
    }
    open.push(drawer);
    // A re-run of this effect for the same drawer keeps its entry.
    if (pushed.at(-1)?.id !== id) {
      push(id);
    }
    return () => {
      open.splice(open.indexOf(drawer), 1);
      setAsking(false);
      if (!syncQueued) {
        syncQueued = true;
        queueMicrotask(syncHistory);
      }
    };
  }, [isOpen, id]);

  return {
    asking,
    keepEditing: () => setAsking(false),
    discard: () => {
      setAsking(false);
      latest.current.onClose();
    },
  };
}
