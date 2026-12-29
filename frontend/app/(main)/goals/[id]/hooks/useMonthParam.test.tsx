// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useMonthParam } from './useMonthParam';

const search = vi.hoisted(() => ({ value: '' }));
const payPeriods = vi.hoisted(() => ({
  context: undefined as { monthStart: { kind: 'day'; day: number } } | undefined,
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn() }),
  usePathname: () => '/goals/goal-1',
  useSearchParams: () => new URLSearchParams(search.value),
}));
vi.mock('@/app/hooks/usePayPeriods', () => ({ usePayPeriods: () => payPeriods }));

describe('useMonthParam', () => {
  beforeEach(() => {
    // Today 23 December 2026.
    vi.useFakeTimers({ now: new Date(2026, 11, 23, 12), toFake: ['Date'] });
    search.value = '';
    payPeriods.context = undefined;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens on the period today falls in when months start on the 20th', () => {
    // 20 Dec 2026 – 19 Jan 2027 is named January 2027.
    payPeriods.context = { monthStart: { kind: 'day', day: 20 } };
    const { result } = renderHook(() => useMonthParam());

    expect(result.current.month).toEqual(new Date(2027, 0, 1));
    expect(result.current.present).toBe('2027-01');
  });

  it('opens on the calendar month when months start on the 1st', () => {
    const { result } = renderHook(() => useMonthParam());

    expect(result.current.month).toEqual(new Date(2026, 11, 1));
    expect(result.current.present).toBe('2026-12');
  });

  it('keeps the month the address names', () => {
    search.value = 'month=2026-07';
    payPeriods.context = { monthStart: { kind: 'day', day: 20 } };
    const { result } = renderHook(() => useMonthParam());

    expect(result.current.month).toEqual(new Date(2026, 6, 1));
  });
});
