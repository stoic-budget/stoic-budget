// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SubscriptionsPastMonth } from './SubscriptionsPastMonth';

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/components/dashboard/use-period-label', () => ({
  usePresentPeriod: () => ({ current: '2026-09' }),
}));
vi.mock('@/app/(main)/dashboard/components/SubscriptionsMonthWidget', () => ({
  SubscriptionsMonthWidget: () => null,
}));
vi.mock('../hooks/useSubscriptionSummary', () => ({
  useSubscriptionSummary: () => ({
    data: { missingRates: ['XTS'], missing: [{ currency: 'XTS', firstDay: '2026-03-09' }] },
  }),
}));
vi.mock('../hooks/useSubscriptionCalendar', () => ({
  useSubscriptionCalendar: () => ({
    data: { missingRates: ['XTT'], missing: [{ currency: 'XTT', firstDay: '2026-03-04' }] },
  }),
}));

describe('SubscriptionsPastMonth and missing rates', () => {
  it('prefills the earliest day either the plans or the calendar lack a rate', () => {
    render(<SubscriptionsPastMonth currency="EUR" />);

    expect(screen.getByRole('status')).toHaveTextContent('XTS, XTT');
    expect(screen.getByRole('link')).toHaveAttribute('href', '/settings/profile?tab=data&section=exchange-rates&day=2026-03-04');
  });
});
