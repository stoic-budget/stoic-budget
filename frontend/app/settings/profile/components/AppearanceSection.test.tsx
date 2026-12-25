import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppearanceSection } from './AppearanceSection';

const NOTE = 'appearanceCard.reduceMotionSystemNote';
const LABEL = 'appearanceCard.reduceMotionLabel';
const REDUCE = '(prefers-reduced-motion: reduce)';

/** Stands in for the OS setting; `set` flips it the way the OS would, with a change event. */
const stubSystemMotion = (reduce: boolean) => {
  const listeners = new Set<() => void>();
  const query = {
    matches: reduce,
    media: REDUCE,
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  };
  vi.stubGlobal(
    'matchMedia',
    vi.fn((media: string) => (media === REDUCE ? query : { ...query, matches: false, media })),
  );
  return {
    set: (next: boolean) => {
      query.matches = next;
      for (const listener of listeners) listener();
    },
  };
};

const renderSection = (setReduceMotion = vi.fn()) => {
  render(
    <AppearanceSection
      tx={path => path.join('.')}
      density="comfortable"
      setDensity={vi.fn()}
      reduceMotion={false}
      setReduceMotion={setReduceMotion}
      showDailyQuote={false}
      setShowDailyQuote={vi.fn()}
      roundAmounts={false}
      setRoundAmounts={vi.fn()}
    />,
  );
  return setReduceMotion;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('AppearanceSection reduce motion', () => {
  it('says the device keeps motion reduced while the switch is off', () => {
    stubSystemMotion(true);
    const setReduceMotion = renderSection();

    expect(screen.getByText(NOTE)).toBeTruthy();

    // The switch still stores the app's own choice, for when the OS setting is off.
    fireEvent.click(screen.getByRole('switch', { name: new RegExp(LABEL) }));
    expect(setReduceMotion).toHaveBeenCalledWith(true);
  });

  it('shows no device note when the OS does not ask for less motion', () => {
    stubSystemMotion(false);
    renderSection();

    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it('shows and hides the note as the OS setting changes, without a reload', () => {
    const system = stubSystemMotion(false);
    renderSection();
    expect(screen.queryByText(NOTE)).toBeNull();

    act(() => system.set(true));
    expect(screen.getByText(NOTE)).toBeTruthy();

    act(() => system.set(false));
    expect(screen.queryByText(NOTE)).toBeNull();
  });
});
