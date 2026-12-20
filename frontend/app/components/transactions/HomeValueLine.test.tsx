// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HomeValueLine } from './HomeValueLine';
import type { HomeValue } from './hooks/useTransactionHomeValue';

const home = vi.hoisted(() => ({ value: null as HomeValue | null }));

vi.mock('./hooks/useTransactionHomeValue', () => ({ useTransactionHomeValue: () => home.value }));
vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({ at: { value: 'at' }, noRate: { value: 'No rate for {{day}} yet' } }),
  useLocale: () => ({ locale: 'en' }),
}));
vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

const rated: HomeValue = {
  currency: 'CAD',
  from: 'USD',
  day: '2026-12-03',
  amount: 3281.04,
  rate: 1.3671,
};

describe('HomeValueLine', () => {
  beforeEach(() => {
    home.value = null;
  });

  it('shows the worth in the workspace currency and the rate of the day', () => {
    home.value = rated;
    render(<HomeValueLine transactionId="tx-1" />);

    const line = screen.getByText(/^= /).textContent ?? '';
    expect(line).toContain('3,281.04');
    expect(line).toContain('at 1.3671');
  });

  it('says there is no rate, and leads to where one is set', () => {
    home.value = { ...rated, amount: null, rate: null };
    render(<HomeValueLine transactionId="tx-1" />);

    expect(screen.getByRole('link').getAttribute('href')).toContain('day=2026-12-03');
    expect(screen.getByRole('link').getAttribute('href')).toContain('USD-CAD');
    expect(screen.queryByText(/^= /)).toBeNull();
  });

  it('shows nothing for a row in the workspace currency', () => {
    const { container } = render(<HomeValueLine transactionId="tx-1" />);

    expect(container).toBeEmptyDOMElement();
  });
});
