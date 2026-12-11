/** Dates and rates follow the app's language and date format, not the browser's. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCurrentExchangeRateLabels } from '@/app/(main)/statements/components/hooks/useCurrentExchangeRateLabels';
import { StatusSectionRenderer } from '@/app/components/side-panel/sections/StatusSection';

vi.mock('@/app/lib/exchange-rate', () => ({ fetchExchangeRate: async () => 3.9512 }));

vi.mock('@/app/components/side-panel/sections/components/SectionWrapper', () => ({
  SectionWrapper: ({ children }: { children: React.ReactNode }) => children,
}));

const useGerman = () => {
  localStorage.setItem('user', JSON.stringify({ locale: 'de', dateFormat: 'auto' }));
};

describe('formatting in the app’s language', () => {
  beforeEach(useGerman);
  afterEach(() => localStorage.clear());

  it('writes the exchange rate with the language’s decimal mark', async () => {
    const columns = [{ id: 'exchangeRate', visible: true }] as never;
    const { result } = renderHook(() =>
      useCurrentExchangeRateLabels({ columns, workspaceCurrency: 'ILS', statements: [] }),
    );

    await waitFor(() => expect(result.current['USD:ILS']).toBe('1 USD = 3,9512 ILS'));
  });

  it('writes a status time the language’s way', () => {
    render(
      <StatusSectionRenderer
        section={{
          id: 'status',
          type: 'status',
          items: [
            { id: 'a', label: 'Sync', status: 'online', timestamp: new Date(2026, 2, 4, 15, 5) },
          ],
        }}
      />,
    );

    expect(screen.getByText('15:05')).toBeInTheDocument();
  });

  it.each([
    '(main)/reports/components/DatevExportCard.tsx',
    'integrations/bank-sync/AccountRow.tsx',
    'integrations/bank-sync/SwitchFeedDialog.tsx',
  ])('%s leaves no date or number to the browser’s locale', file => {
    const source = readFileSync(join(__dirname, '..', file), 'utf8');

    expect(source).not.toMatch(/toLocale\w*String\(\s*(\)|undefined|\[\])/);
  });
});
