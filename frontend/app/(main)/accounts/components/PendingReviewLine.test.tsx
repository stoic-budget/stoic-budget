// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { walletItem } from '@/app/test/fixtures/contracts';
import { PendingReviewLine } from './PendingReviewLine';

vi.mock('@/app/i18n', async () => {
  const { autoDictionary, value } = await import(
    '@/app/components/dashboard/__tests__/intlayer-mock'
  );
  return {
    useLocale: () => ({ locale: 'en' }),
    useIntlayer: () =>
      autoDictionary({
        pendingReview: value('In Review: {{count}}'),
        pendingReviewSum: value('Not counted yet: {{count}} in Review ({{amount}})'),
        openReview: value('Open Review'),
      }),
  };
});
vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

const account = (pendingReviewCount: number, pendingReviewAmount: number | null) =>
  walletItem({ id: 'w-1', name: 'Checking', currency: 'USD', pendingReviewCount, pendingReviewAmount });

describe('PendingReviewLine', () => {
  it('names the rows left out of the balance and what they add up to', () => {
    render(<PendingReviewLine account={account(3, 9600)} style={{}} />);

    expect(screen.getByText(/Not counted yet: 3 in Review/)).toHaveTextContent('(+$9,600.00)');
  });

  it('keeps the minus on rows that take money out', () => {
    render(<PendingReviewLine account={account(2, -120.5)} style={{}} />);

    expect(screen.getByText(/Not counted yet: 2 in Review/)).toHaveTextContent('(-$120.50)');
  });

  it('says only the count when a row has no rate', () => {
    render(<PendingReviewLine account={account(1, null)} style={{}} />);

    expect(screen.getByText('In Review: 1')).toBeInTheDocument();
  });

  it('says nothing with nothing waiting, and links to Review only when asked to', () => {
    const { container, rerender } = render(<PendingReviewLine account={account(0, 0)} style={{}} />);
    expect(container).toBeEmptyDOMElement();

    rerender(<PendingReviewLine account={account(1, 5)} style={{}} showLink />);
    expect(screen.getByRole('link', { name: 'Open Review' })).toHaveAttribute('href', '/review');
  });
});
