// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MissingRatesBanner, SetRateLink } from './MissingRatesBanner';

vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({
    missingRates: { value: 'At face value: {{currencies}}' },
    notCountedRates: { value: 'Not counted: {{currencies}}' },
    missingRatesAction: { value: 'Set a rate' },
    setRateForDay: { value: 'Set a rate for {{day}}' },
  }),
}));
vi.mock('@/app/lib/user-format-store', () => ({ formatStoredDate: (day: string) => `on ${day}` }));
vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

describe('MissingRatesBanner', () => {
  it('says apart what was left out and what counted at face value (#1116)', () => {
    render(<MissingRatesBanner currencies={['XTS']} notCounted={['EUR', 'GBP']} />);

    expect(screen.getByText('Not counted: EUR, GBP')).toBeTruthy();
    expect(screen.getByText('At face value: XTS')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Set a rate' })).toBeTruthy();
  });

  it('names only the left-out currencies when nothing counted at face value', () => {
    render(<MissingRatesBanner currencies={[]} notCounted={['EUR']} />);

    expect(screen.getByText('Not counted: EUR')).toBeTruthy();
    expect(screen.queryByText(/At face value/)).toBeNull();
  });

  it('names the day the rate must cover when it is known', () => {
    render(<SetRateLink day="2026-03-04" />);

    expect(screen.getByRole('link', { name: 'Set a rate for on 2026-03-04' })).toHaveAttribute(
      'href',
      '/settings/profile?tab=data&section=exchange-rates&day=2026-03-04',
    );
  });

  it('is absent with neither list', () => {
    const { container } = render(<MissingRatesBanner currencies={[]} />);

    expect(container.firstChild).toBeNull();
  });
});
