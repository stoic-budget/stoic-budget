'use client';

import { useEffect, useId, useRef, useState } from 'react';

/**
 * The browser's (and the phone's) Back closes the drawer on top instead of
 * leaving the page. Each open drawer adds a history entry at the same address;
 * Back takes it off and the drawer closes. A drawer closed any other way (its
 * X, Escape, Save) takes its entry off itself, so Back afterwards leaves the
 * page as before. With unsaved edits, Back asks first.
 */

const MARKER = 'senecaDrawer';

type Pushed = { id: string; leaving: boolean };
type OpenDrawer = { id: string; onBack: () => void };

/** This app's drawer entries on top of the history, oldest first. */
const pushed: Pushed[] = [];
/** Drawers on screen in the order they opened. */
const open: OpenDrawer[] = [];
/** Pops this file caused with `history.go`, so they close nothing. */
let ownPops = 0;
let syncQueued = false;
let listening = false;

const markerOf = (state: unknown): unknown =>
  state && typeof state === 'object' ? (state as Record<string, unknown>)[MARKER] : undefined;

function push(id: string): void {
  pushed.push({ id, leaving: false });
  window.history.pushState({ [MARKER]: id }, '');
}

function onPopState(event: PopStateEvent): void {
  if (ownPops > 0) {
    ownPops -= 1;
    return;
  }
  // Where Back (or a long-press several steps back) landed among our entries.
  const landed = pushed.findIndex(entry => entry.id === markerOf(event.state));
  pushed.length = landed + 1;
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
  ownPops += 1;
  window.history.go(-steps);
}

/** Called before a shortcut or palette jump closes every drawer and navigates. */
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
  const latest = useRef({ canClose, dirty, onClose });
  useEffect(() => {
    latest.current = { canClose, dirty, onClose };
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
        setAsking(now.canClose);
      },
    };
    // Stays for good: the pop that takes off the last drawer's entry comes after it closed.
    if (!listening) {
      listening = true;
      window.addEventListener('popstate', onPopState);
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
