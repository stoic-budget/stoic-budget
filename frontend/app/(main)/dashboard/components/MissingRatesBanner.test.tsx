// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MissingRatesBanner } from './MissingRatesBanner';

vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({
    missingRates: { value: 'At face value: {{currencies}}' },
    notCountedRates: { value: 'Not counted: {{currencies}}' },
    missingRatesAction: 'Set a rate',
  }),
}));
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

  it('is absent with neither list', () => {
    const { container } = render(<MissingRatesBanner currencies={[]} />);

    expect(container.firstChild).toBeNull();
  });
});
