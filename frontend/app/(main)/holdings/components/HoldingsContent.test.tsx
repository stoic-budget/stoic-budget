// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HoldingsContent } from './HoldingsContent';

const preset = vi.hoisted(() => ({ data: undefined as unknown, error: false }));

vi.mock('@/app/(main)/net-worth/hooks/useNetWorth', () => ({
  useNetWorthPreset: () => preset,
  NET_WORTH_RANGES: [],
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/app/components/ui/page-title', () => ({ PageTitle: () => null }));
vi.mock('@/app/(main)/net-worth/components/AllocationMixCard', () => ({
  AllocationMixCard: () => null,
}));
vi.mock('@/app/(main)/net-worth/components/InvestmentsCard', () => ({
  InvestmentsCard: () => <div data-testid="investments" />,
}));
vi.mock('@/app/(main)/net-worth/components/MetalsCard', () => ({ MetalsCard: () => null }));
vi.mock('@/app/(main)/net-worth/components/property/PropertyCard', () => ({
  PropertyCard: () => null,
}));
vi.mock('@/app/i18n', async () => {
  const { autoDictionary, value } = await import(
    '@/app/components/dashboard/__tests__/intlayer-mock'
  );
  return {
    useIntlayer: () => autoDictionary({ error: value('Could not load net worth') }),
    useLocale: () => ({ locale: 'en' }),
  };
});

describe('HoldingsContent', () => {
  it('says that the read failed instead of waiting for ever', () => {
    preset.data = undefined;
    preset.error = true;
    render(<HoldingsContent />);
    expect(screen.getByRole('alert').textContent).toContain('Could not load net worth');
  });

  it('shows the investments once the currency is known', () => {
    preset.data = { currency: 'USD', properties: [] };
    preset.error = false;
    render(<HoldingsContent />);
    expect(screen.getByTestId('investments')).toBeInTheDocument();
  });
});
