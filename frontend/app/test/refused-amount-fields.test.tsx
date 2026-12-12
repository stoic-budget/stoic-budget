// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { LoanWhatIfPanel } from '@/app/(main)/accounts/components/loan/LoanWhatIfPanel';
import { HoldingCloses } from '@/app/(main)/net-worth/components/HoldingCloses';
import { AmountField } from '@/app/(main)/roi/components/AmountField';
import { AmountBoundInput } from '@/app/(main)/statements/components/filters/AmountBoundInput';
import type { LoanSchedule } from '@/app/lib/contracts';

vi.mock('@/app/(main)/accounts/hooks/useLoan', () => ({
  useLoanWhatIf: () => ({ result: null, pending: false, run: vi.fn(), reset: vi.fn() }),
}));
vi.mock('@/app/i18n', async () => {
  const { autoDictionary } = await import('@/app/components/dashboard/__tests__/intlayer-mock');
  return { useLocale: () => ({ locale: 'en' }), useIntlayer: () => autoDictionary({}) };
});

/** Types an unreadable amount and then a readable one: marked in error only for the first. */
function expectMarked(input: HTMLElement) {
  expect(input).toHaveAttribute('aria-invalid', 'false');
  fireEvent.change(input, { target: { value: '1,2,3' } });
  expect(input).toHaveAttribute('aria-invalid', 'true');
  fireEvent.change(input, { target: { value: '12.5' } });
  expect(input).toHaveAttribute('aria-invalid', 'false');
}

describe('an amount that cannot be read is marked on its field', () => {
  it('in the loan what-if panel', () => {
    const schedule = {
      currency: 'EUR',
      today: '2026-03-10',
      plan: { rows: [] },
    } as unknown as LoanSchedule;
    render(<LoanWhatIfPanel walletId="w-1" schedule={schedule} money={String} locale="en" />);
    expectMarked(document.getElementById('what-if-one-off') as HTMLElement);
    expectMarked(document.getElementById('what-if-monthly') as HTMLElement);
  });

  it('in the form for a holding close', () => {
    render(
      <HoldingCloses
        currency="EUR"
        locale="en"
        closes={[]}
        saving={false}
        onAdd={async () => undefined}
        onDelete={async () => undefined}
        onImport={async () => ({ created: 0, updated: 0, skipped: [] })}
      />,
    );
    expectMarked(document.querySelector('input[inputmode="decimal"]') as HTMLElement);
  });

  it('in the ROI calculator', () => {
    const Field = () => {
      const [value, setValue] = useState('');
      return (
        <AmountField label="Cost" value={value} onChange={setValue} currencySymbol="€" locale="en" />
      );
    };
    render(<Field />);
    expectMarked(screen.getByLabelText('Cost'));
  });

  it('in an amount filter', () => {
    // The drawer styles the box with the `border` shorthand: it must come back whole.
    const style = { border: '1px solid rgb(1, 2, 3)' };
    render(<AmountBoundInput value={null} onChange={() => {}} style={style} />);
    expectMarked(screen.getByRole('textbox'));
    expect(screen.getByRole('textbox').style.border).toBe(style.border);
  });
});
