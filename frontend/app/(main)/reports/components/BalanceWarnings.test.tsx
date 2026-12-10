import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BalanceRatesNote } from './BalanceWarnings';

describe('BalanceRatesNote', () => {
  it('names the currencies and links to the first day one is needed', () => {
    render(
      <BalanceRatesNote
        sheet={{ missingRates: ['XTS'], missing: [{ currency: 'XTS', firstDay: '2026-03-04' }] }}
        label="Left out"
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Left out: XTS');
    expect(screen.getByRole('link', { name: /Set a rate/ })).toHaveAttribute(
      'href',
      '/settings/profile?tab=data&section=exchange-rates&day=2026-03-04',
    );
  });
});
