import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ForecastDay } from '../hooks/useForecast';
import { ForecastChart } from './ForecastChart';

vi.mock('@/app/i18n', () => ({ useLocale: () => ({ locale: 'en' }) }));
vi.mock('@/app/components/charts/lazy-charts', () => ({ LazyNetWorthArea: () => null }));

const day = (date: string, balance: number): ForecastDay => ({
  date,
  inflow: 0,
  outflow: 0,
  everyday: 0,
  irregularIncome: 0,
  balance,
});
const days = [day('2026-12-23', 1200), day('2027-03-22', 900)];

afterEach(() => window.localStorage.clear());

describe('ForecastChart range', () => {
  it('names its first and last day in the date format chosen in settings', () => {
    window.localStorage.setItem('user', JSON.stringify({ dateFormat: 'dmy' }));
    render(<ForecastChart days={days} formatValue={String} />);

    expect(screen.getByText('23.12.2026')).toBeTruthy();
    expect(screen.getByText('22.03.2027')).toBeTruthy();
  });

  it('keeps the language\'s own look on "Auto"', () => {
    render(<ForecastChart days={days} formatValue={String} />);

    expect(screen.getByText('Dec 23, 2026')).toBeTruthy();
    expect(screen.getByText('Mar 22, 2027')).toBeTruthy();
  });
});
