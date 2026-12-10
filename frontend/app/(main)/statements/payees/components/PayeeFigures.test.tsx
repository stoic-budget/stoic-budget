import { render, screen } from '@testing-library/react';
import { expectRateLink } from '@/app/test/rate-link';
import { describe, expect, it, vi } from 'vitest';
import type { PayeeSummary } from '@/app/lib/contracts/payees/payees';
import { PayeeFigures } from './PayeeFigures';

vi.mock('@/app/i18n', () => ({
  useLocale: () => ({ locale: 'en' }),
  useIntlayer: () => ({
    spentYear: 'Spent in a year',
    receivedYear: 'Received in a year',
    average: 'Average',
    missingRates: { value: 'No rate for {{currencies}}' },
    missingRatesAction: { value: 'Set a rate' },
  }),
}));
vi.mock('@/app/components/ui/PrivateAmount', () => ({
  PrivateAmount: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));

const unrated = {
  currency: 'EUR',
  months: [],
  spentLastYear: null,
  receivedLastYear: null,
  count: 3,
  spentCount: 3,
  averageSpent: null,
  firstSeen: null,
  lastSeen: null,
  missingRates: ['XTS'],
} as unknown as PayeeSummary;

describe('PayeeFigures', () => {
  it('shows a dash, not a smaller sum, for the year of a payee with an unrated row', () => {
    render(<PayeeFigures summary={unrated} money={value => `€${value}`} />);
    expect(screen.getByText('Spent in a year')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('XTS');
    expectRateLink();
  });

  it('keeps leading with received for a payee that only ever paid in', () => {
    render(
      <PayeeFigures
        summary={{ ...unrated, spentCount: 0, receivedLastYear: 80 }}
        money={value => `€${value}`}
      />,
    );
    expect(screen.queryByText('Spent in a year')).not.toBeInTheDocument();
    expect(screen.getByText('€80')).toBeInTheDocument();
  });
});
