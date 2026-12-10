// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { expectRateLink } from '@/app/test/rate-link';
import { SpentTile } from '../SpentTile';

vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({ leftToSpendNoRate: { value: 'No rate for' } }),
  useLocale: () => ({ locale: 'en' }),
}));
vi.mock('../use-left-to-spend', () => ({
  useLeftToSpend: () => ({
    loaded: true,
    left: {
      budgeted: true,
      currency: 'EUR',
      allowed: null,
      spent: null,
      left: null,
      unconverted: ['XTS'],
    },
  }),
}));

describe('SpentTile', () => {
  it('leads to the rates page while a currency has no rate', () => {
    render(
      <SpentTile
        month="2026-09"
        label="Spent"
        leftLabel="Left"
        value="€5"
        spentValue="€5"
        href="/statements"
      />,
    );

    expectRateLink();
  });
});
