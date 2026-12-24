import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppearanceSection } from './AppearanceSection';

const NOTE = 'appearanceCard.reduceMotionSystemNote';
const LABEL = 'appearanceCard.reduceMotionLabel';

const stubSystemMotion = (reduce: boolean) =>
  vi.stubGlobal(
    'matchMedia',
    vi.fn((media: string) => ({
      matches: reduce && media === '(prefers-reduced-motion: reduce)',
      media,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );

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
});
