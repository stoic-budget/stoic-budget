// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MissingRatesBanner, SetRateLink } from './MissingRatesBanner';

vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({
    notCountedRates: { value: 'Not counted: {{currencies}}' },
    missingRatesAction: { value: 'Set a rate' },
    setRateForDay: { value: 'Set a rate for {{day}}' },
  }),
}));
vi.mock('@/app/lib/user-format-store', () => ({ formatStoredDate: (day: string) => `on ${day}` }));
vi.mock('next/link', () => ({
  default: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>,
}));

describe('MissingRatesBanner', () => {
  it('names the pair a gap needs and puts it on the link', () => {
    render(
      <MissingRatesBanner
        notCounted={['NOK']}
        missing={[
          { currency: 'NOK', to: 'ZAR', firstDay: '2026-05-06' },
          { currency: 'XTS', firstDay: '2026-05-07' },
        ]}
      />,
    );

    expect(screen.getByText('Not counted: NOK → ZAR, XTS')).toBeTruthy();
    expect(screen.getByRole('link')).toHaveAttribute(
      'href',
      '/settings/profile?tab=data&section=exchange-rates&day=2026-05-06&need=NOK-ZAR,XTS',
    );
  });

  it('names the left-out currencies, with the way to set a rate', () => {
    render(<MissingRatesBanner missing={undefined} notCounted={['EUR', 'GBP']} />);

    expect(screen.getByText('Not counted: EUR, GBP')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Set a rate' })).toBeTruthy();
  });

  it('prefills the earliest day the named currencies lack', () => {
    render(
      <MissingRatesBanner
        missing={[
          { currency: 'XTS', firstDay: '2026-05-01' },
          { currency: 'XXX', firstDay: '2026-03-04' },
        ]}
      />,
    );

    expect(screen.getByText('Not counted: XTS, XXX')).toBeTruthy();
    expect(screen.getByRole('link')).toHaveAttribute('href', '/settings/profile?tab=data&section=exchange-rates&day=2026-03-04');
  });

  it('names the day the rate must cover when it is known', () => {
    render(<SetRateLink gaps={undefined} day="2026-03-04" />);

    expect(screen.getByRole('link', { name: 'Set a rate for on 2026-03-04' })).toHaveAttribute(
      'href',
      '/settings/profile?tab=data&section=exchange-rates&day=2026-03-04',
    );
  });

  it('takes the theme accent wherever it stands, not the browser blue', () => {
    render(<SetRateLink gaps={undefined} />);

    expect(screen.getByRole('link')).toHaveClass('seneca-rates-link');
  });

  it('is absent with nothing left out', () => {
    const { container } = render(<MissingRatesBanner missing={undefined} notCounted={[]} />);

    expect(container.firstChild).toBeNull();
  });
});
