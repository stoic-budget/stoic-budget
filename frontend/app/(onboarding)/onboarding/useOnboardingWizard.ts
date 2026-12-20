'use client';

import { useCallback, useEffect, useState } from 'react';
import type { WorkspaceProfile } from '@/app/components/navigation/helpers/navigation-config';
import type { MonthStartSetting } from '@/app/lib/contracts';
import type { AppLocale as SupportedLocale } from '@/app/lib/locale';
import type { DateFormatPreference } from '@/app/lib/user-format';
import { currencyFromTimeZone } from './lib/currency-from-time-zone';

const DEFAULT_CURRENCY = 'USD';

export type { AppLocale as SupportedLocale } from '@/app/lib/locale';

export interface OnboardingBusinessDetails {
  legalName: string;
  taxId: string;
  registrationId: string;
  addressLines: string;
}

export const EMPTY_BUSINESS_DETAILS: OnboardingBusinessDetails = {
  legalName: '',
  taxId: '',
  registrationId: '',
  addressLines: '',
};

export interface OnboardingData {
  locale: SupportedLocale;
  timeZone: string | null;
  dateFormat: DateFormatPreference;
  firstDayOfWeek: number | null;
  workspaceName: string;
  workspaceCurrency: string;
  /** Where the currency came from: our guess from the time zone, the workspace's own, or the person's pick. */
  currencyGuess?: 'timeZone' | 'workspace' | 'touched';
  /** Not asked: the workspace's own, or one picked at random so a new card is never blank. */
  workspaceBackgroundImage: string | null;
  /** Null until answered: the question has no default. */
  profile: WorkspaceProfile | null;
  /** Home workspaces only; unset means the default, the 1st. */
  monthStart?: MonthStartSetting;
  /** ISO 3166-1 alpha-2; null for "not listed / decide later". */
  taxCountry: string | null;
  business: OnboardingBusinessDetails;
}

/**
 * The answers and the step index. Which steps exist depends on the answers (the
 * business step follows the profile), so the page owns the step list and the
 * bounds; this only holds state.
 */
export function useOnboardingWizard(initialData: OnboardingData) {
  const [currentStep, setCurrentStep] = useState(0);
  const [data, setData] = useState<OnboardingData>(initialData);

  // Picking a currency by hand (a patch that does not say where it came from) ends the guessing.
  const updateData = useCallback((patch: Partial<OnboardingData>) => {
    const picked = 'workspaceCurrency' in patch && !('currencyGuess' in patch);
    setData(prev => ({ ...prev, ...patch, ...(picked && { currencyGuess: 'touched' as const }) }));
  }, []);

  // The time zone suggests the currency until the person (or their workspace) has one.
  const { timeZone, workspaceCurrency, currencyGuess } = data;
  useEffect(() => {
    const ours = currencyGuess === 'timeZone';
    if (currencyGuess === 'touched' || (!ours && workspaceCurrency !== DEFAULT_CURRENCY)) {
      return;
    }
    const guess = currencyFromTimeZone(timeZone);
    const next = guess ?? DEFAULT_CURRENCY;
    if (guess && (!ours || next !== workspaceCurrency)) {
      updateData({ workspaceCurrency: next, currencyGuess: 'timeZone' });
    } else if (!guess && ours) {
      updateData({ workspaceCurrency: DEFAULT_CURRENCY, currencyGuess: undefined });
    }
  }, [timeZone, workspaceCurrency, currencyGuess, updateData]);

  return { currentStep, setCurrentStep, data, updateData };
}
