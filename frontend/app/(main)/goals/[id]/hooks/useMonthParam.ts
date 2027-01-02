'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useMemo } from 'react';
import { usePresentPeriod } from '@/app/components/dashboard/use-period-label';
import { AS_OF_PARAM } from '@/app/lib/as-of-month';
import { formatMonthParam, parseMonthParam } from '../../../dashboard/helpers/dashboard-url-state';

export interface MonthParamState {
  month: Date;
  /** The workspace month today falls in (`YYYY-MM`): the month opened without one in the URL, and the newest to pick. */
  present: string;
  changeMonth: (year: number, monthIndex: number) => void;
}

/**
 * The selected month lives in the URL (`?month=YYYY-MM`) so a reload or a shared
 * link restores the same view, the way the dashboard does it.
 */
export function useMonthParam(): MonthParamState {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const query = searchParams?.toString() ?? '';

  const present = usePresentPeriod().current;
  // The flow reads the month as the workspace's: with months from the 20th, 23 December is January's.
  const month = useMemo(
    () => parseMonthParam(searchParams?.get('month')) ?? parseMonthParam(present) ?? new Date(),
    [searchParams, present],
  );

  const changeMonth = useCallback(
    (year: number, monthIndex: number): void => {
      const next = new URLSearchParams(query);
      next.set('month', formatMonthParam(new Date(year, monthIndex, 1)));
      // Another month than the dashboard's that opened the goal: its strip goes.
      next.delete(AS_OF_PARAM);
      router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    },
    [router, pathname, query],
  );

  return { month, present, changeMonth };
}
