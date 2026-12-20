// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { EMPTY_BUSINESS_DETAILS, type OnboardingData, useOnboardingWizard } from './useOnboardingWizard';

const initial: OnboardingData = {
  locale: 'en',
  timeZone: 'Europe/London',
  dateFormat: 'auto',
  firstDayOfWeek: null,
  workspaceName: '',
  workspaceCurrency: 'USD',
  workspaceBackgroundImage: null,
  profile: null,
  taxCountry: null,
  business: EMPTY_BUSINESS_DETAILS,
};

describe('currency from the time zone', () => {
  it('starts in the zone\'s currency and says it was guessed', () => {
    const { result } = renderHook(() => useOnboardingWizard(initial));
    expect(result.current.data).toMatchObject({ workspaceCurrency: 'GBP', currencyGuess: 'timeZone' });
  });

  it('follows a changed time zone, and returns to USD for one it does not know', () => {
    const { result } = renderHook(() => useOnboardingWizard(initial));
    act(() => result.current.updateData({ timeZone: 'Australia/Sydney' }));
    expect(result.current.data.workspaceCurrency).toBe('AUD');
    act(() => result.current.updateData({ timeZone: 'Etc/UTC' }));
    expect(result.current.data).toMatchObject({ workspaceCurrency: 'USD', currencyGuess: undefined });
  });

  it('leaves a pick made by hand alone, even when the time zone changes', () => {
    const { result } = renderHook(() => useOnboardingWizard(initial));
    act(() => result.current.updateData({ workspaceCurrency: 'CHF' }));
    act(() => result.current.updateData({ timeZone: 'Australia/Sydney' }));
    expect(result.current.data).toMatchObject({ workspaceCurrency: 'CHF', currencyGuess: 'touched' });
  });

  it('leaves the currency of an existing workspace alone', () => {
    const { result } = renderHook(() => useOnboardingWizard({ ...initial, workspaceCurrency: 'EUR', currencyGuess: 'workspace' }));
    expect(result.current.data.workspaceCurrency).toBe('EUR');
  });

  it('replaces the default a bootstrap brought in with the guess', () => {
    const { result } = renderHook(() => useOnboardingWizard({ ...initial, timeZone: null }));
    act(() => result.current.updateData({ timeZone: 'Europe/London', workspaceCurrency: 'USD', currencyGuess: 'workspace' }));
    expect(result.current.data).toMatchObject({ workspaceCurrency: 'GBP', currencyGuess: 'timeZone' });
  });
});
