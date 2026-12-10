// @vitest-environment jsdom
import { expectRateLink } from '@/app/test/rate-link';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { GoalAccount } from '@/app/lib/contracts';
import { GoalAccountNote } from './GoalAccountNote';

vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({
    following: { value: '{{account}} follows' },
    archived: { value: '{{account}} archived' },
    noRate: { value: 'No {{from}} → {{to}} rate, so {{account}} does not count' },
    missingRatesAction: { value: 'Set a rate' },
  }),
}));

const account = (over: Partial<GoalAccount>): GoalAccount => ({
  id: 'w1',
  name: 'Daily',
  currency: 'USD',
  balance: 100,
  status: 'no_rate',
  ...over,
});

describe('GoalAccountNote', () => {
  it("names the account's own pair when a row of it has no rate, not the goal's", () => {
    render(
      <GoalAccountNote
        account={account({ balance: null, unconvertedCurrencies: ['EUR'] })}
        goalCurrency="GBP"
      />,
    );

    expect(screen.getByTestId('goal-account-note').textContent).toBe(
      'No EUR → USD rate, so Daily does not count Set a rate',
    );
    expectRateLink();
  });

  it("names the account's currency into the goal's when that pair has no rate", () => {
    render(<GoalAccountNote account={account({})} goalCurrency="GBP" />);

    expect(screen.getByTestId('goal-account-note').textContent).toBe(
      'No USD → GBP rate, so Daily does not count Set a rate',
    );
  });
});
