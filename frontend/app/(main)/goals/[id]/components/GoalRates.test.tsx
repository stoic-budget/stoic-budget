// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { GoalItemsResponse } from '@/app/lib/contracts';
import { expectRateLink } from '@/app/test/rate-link';
import { GoalItemsCard } from './GoalItemsCard';
import { GoalProgressHeader } from './GoalProgressHeader';

vi.mock('@/app/i18n', async () => {
  const { autoDictionary } = await import('@/app/components/dashboard/__tests__/intlayer-mock');
  return { useLocale: () => ({ locale: 'en' }), useIntlayer: () => autoDictionary() };
});

describe('a goal with a currency that has no rate', () => {
  it('has no progress bar and offers to set the rate', () => {
    render(
      <GoalProgressHeader
        goal={{
          id: 'goal-1',
          name: 'New bike',
          targetAmount: 900,
          currentAmount: null,
          remaining: null,
          targetDate: null,
        }}
        labels={{ reached: 'Reached', remaining: 'left' }}
        locale="en"
        formatAmount={String}
      />,
    );

    expect(screen.queryByRole('progressbar')).toBeNull();
    expectRateLink();
  });

  it('names the currency behind the cost totals with its first missing day', () => {
    const data = {
      currency: 'EUR',
      items: [],
      summary: {
        estimatedTotal: null,
        committedTotal: null,
        paidTotal: null,
        outstanding: null,
        targetAmount: 900,
        unallocated: null,
        missing: [{ currency: 'XTS', firstDay: '2026-03-04' }],
      },
    } as GoalItemsResponse;
    render(
      <GoalItemsCard
        data={{
          ...data,
          items: [
            {
              id: 'i-1',
              name: 'Frame',
              estimatedAmount: 5,
              actualAmount: null,
              currency: 'XTS',
              dueMonth: null,
              note: null,
              status: 'planned',
              createdAt: '2026-03-04T00:00:00.000Z',
            } as unknown as GoalItemsResponse['items'][number],
          ],
        }}
        locale="en"
        onAdd={() => undefined}
        onEdit={() => undefined}
        onRemove={() => undefined}
      />,
    );

    expect(screen.getByRole('status').textContent).toContain('notCountedRates');
    expectRateLink('2026-03-04');
  });
});
