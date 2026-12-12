// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TransferCandidateButton } from './TransferCandidateButton';

vi.mock('@/app/i18n', () => ({ useLocale: () => ({ locale: 'en' }) }));
vi.mock('@/app/lib/use-payee-name', () => ({ usePayeeName: () => (name: string) => name }));

describe('TransferCandidateButton', () => {
  it('prints an amount in a code that is not a currency with the code, without throwing', () => {
    const candidate = {
      id: 'tx-9',
      amount: -7,
      transactionDate: '2026-03-05',
      counterpartyName: 'ACME Store',
    };

    render(
      <TransferCandidateButton
        candidate={candidate as never}
        currency="USDT"
        disabled={false}
        onPick={vi.fn()}
      />,
    );

    expect(screen.getByRole('button').textContent).toContain('7.00 USDT');
  });
});
