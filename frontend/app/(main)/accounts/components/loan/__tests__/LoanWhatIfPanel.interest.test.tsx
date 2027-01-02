// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LoanSchedule, LoanWhatIf } from '@/app/lib/contracts';
import { LoanWhatIfPanel } from '../LoanWhatIfPanel';

const summary = { periods: 600, payoffDate: '2076-01-10', totalInterest: 1, totalPaid: 2 };
let interestSaved: number | null = null;

vi.mock('@/app/(main)/accounts/hooks/useLoan', () => ({
  useLoanWhatIf: () => ({
    result: {
      baseline: summary,
      scenario: summary,
      monthsSaved: 0,
      interestSaved,
      paymentBefore: null,
      paymentAfter: null,
    } as unknown as LoanWhatIf,
    pending: false,
    run: vi.fn(),
    reset: vi.fn(),
  }),
}));
vi.mock('@/app/i18n', async () => {
  const { autoDictionary } = await import('@/app/components/dashboard/__tests__/intlayer-mock');
  return { useLocale: () => ({ locale: 'en' }), useIntlayer: () => autoDictionary({}) };
});

const schedule = {
  currency: 'CLF',
  today: '2026-03-10',
  plan: { rows: [] },
} as unknown as LoanSchedule;
const money = (value: number) => `CLF ${value}`;

describe('the loan what-if interest saved (#1725)', () => {
  afterEach(cleanup);

  it('says the saving cannot be counted instead of showing a figure', () => {
    interestSaved = null;
    render(<LoanWhatIfPanel walletId="w-1" schedule={schedule} money={money} locale="en" />);
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.getByText('interestSavedTooLarge')).toBeInTheDocument();
  });

  it('shows the saving when it can be counted', () => {
    interestSaved = 125.5;
    render(<LoanWhatIfPanel walletId="w-1" schedule={schedule} money={money} locale="en" />);
    expect(screen.getByText('CLF 125.5')).toBeInTheDocument();
    expect(screen.queryByText('interestSavedTooLarge')).toBeNull();
  });
});
