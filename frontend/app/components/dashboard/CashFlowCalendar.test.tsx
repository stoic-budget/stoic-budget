// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CashFlowCalendar, monthGrid } from './CashFlowCalendar';

vi.mock('@/app/i18n', () => ({ useLocale: () => ({ locale: 'en' }) }));

// October 2026 starts on a Thursday.
const OCTOBER = '2026-10-01';

describe('monthGrid', () => {
  it('starts the weeks on Monday by default', () => {
    expect(monthGrid(OCTOBER).indexOf(OCTOBER)).toBe(3);
  });

  it('starts the weeks on the day asked for', () => {
    expect(monthGrid(OCTOBER, 0).indexOf(OCTOBER)).toBe(4);
    expect(monthGrid(OCTOBER, 4).indexOf(OCTOBER)).toBe(0);
  });
});

describe('CashFlowCalendar', () => {
  afterEach(() => window.localStorage.clear());

  const show = () =>
    render(
      <CashFlowCalendar
        days={[{ date: OCTOBER, income: 0, expense: 10 } as never]}
        entriesByDay={undefined}
        formatAmount={value => String(value)}
      />,
    );
  const weekdayLabels = () =>
    Array.from(document.querySelectorAll('.seneca-spend-calendar__weekday')).map(
      cell => cell.textContent,
    );

  it('heads the week with the first day chosen in the profile', async () => {
    window.localStorage.setItem('user', JSON.stringify({ locale: 'en', firstDayOfWeek: 0 }));
    show();

    await screen.findByText('Sun');
    expect(weekdayLabels()[0]).toBe('Sun');
    // 1 October 2026 is a Thursday: the fifth cell of a Sunday-first week.
    const cells = Array.from(document.querySelectorAll('.seneca-spend-calendar__grid')[1].children);
    expect(cells.findIndex(cell => cell.textContent?.startsWith('1'))).toBe(4);
  });

  it('keeps Monday first without a choice', () => {
    window.localStorage.setItem('user', JSON.stringify({ locale: 'en' }));
    show();

    expect(weekdayLabels()[0]).toBe('Mon');
  });
});
