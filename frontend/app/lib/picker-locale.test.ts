// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { format } from 'date-fns';
import { afterEach, describe, expect, it } from 'vitest';
import { loadPickerLocale, usePickerAdapterLocale, withWeekStart } from './picker-locale';

describe('loadPickerLocale', () => {
  it('gives Russian month names and placeholders', async () => {
    const { dateLocale, localeText } = await loadPickerLocale('ru');

    // Standalone month for the "month year" field, short names for the month grid.
    expect(format(new Date(2026, 9, 1), 'LLLL yyyy', { locale: dateLocale })).toBe('октябрь 2026');
    expect(format(new Date(2026, 9, 1), 'MMM', { locale: dateLocale })).toBe('окт.');
    expect(
      localeText?.fieldMonthPlaceholder?.({ contentType: 'letter', format: 'LLLL' } as never),
    ).toBe('ММММ');
  });

  it('falls back to a related date locale where date-fns has none', async () => {
    const { dateLocale, localeText } = await loadPickerLocale('hsb');

    expect(dateLocale.code).toBe('de');
    // MUI has no Upper Sorbian either: its labels stay at the English default.
    expect(localeText).toBeUndefined();
  });
});

describe('withWeekStart', () => {
  it('starts the week on the day chosen in the profile', async () => {
    const { dateLocale } = await loadPickerLocale('ru');

    expect(dateLocale.options?.weekStartsOn).toBe(1);
    expect(withWeekStart(dateLocale, 0).options?.weekStartsOn).toBe(0);
    expect(withWeekStart(dateLocale, 0).code).toBe('ru');
  });

  it("keeps the language's own start without a choice", async () => {
    const { dateLocale } = await loadPickerLocale('ru');

    expect(withWeekStart(dateLocale, null)).toBe(dateLocale);
  });
});

describe('usePickerAdapterLocale', () => {
  afterEach(() => window.localStorage.clear());

  it('starts the pickers on the profile choice in English and in another language', async () => {
    window.localStorage.setItem('user', JSON.stringify({ firstDayOfWeek: 1 }));
    const english = renderHook(() => usePickerAdapterLocale(undefined));
    expect(english.result.current?.code).toBe('en-US');
    expect(english.result.current?.options?.weekStartsOn).toBe(1);

    window.localStorage.setItem('user', JSON.stringify({ firstDayOfWeek: 0 }));
    const russian = await loadPickerLocale('ru');
    const other = renderHook(() => usePickerAdapterLocale(russian));
    expect(other.result.current?.code).toBe('ru');
    expect(other.result.current?.options?.weekStartsOn).toBe(0);
  });

  it("leaves the adapter's default in English without a choice", () => {
    const { result } = renderHook(() => usePickerAdapterLocale(undefined));

    expect(result.current).toBeUndefined();
  });
});
