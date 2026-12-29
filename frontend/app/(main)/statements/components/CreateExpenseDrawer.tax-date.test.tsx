// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearManualPrefill, stashManualPrefill } from '@/app/lib/manual-expense-prefill';
import type { ManualExpenseDraft, TaxRateOption } from '@/app/lib/statement-expense-drawer';
import CreateExpenseDrawer from './CreateExpenseDrawer';

vi.mock('./ExpenseAccountField', () => ({ ExpenseAccountField: () => null }));
vi.mock('./RecentEntryChips', () => ({ RecentEntryChips: () => null }));
vi.mock('./ScanImportLinks', () => ({ ScanImportLinks: () => null }));
vi.mock('@/app/hooks/useIsMobile', () => ({ useIsMobile: () => false }));
vi.mock('./ExpenseDatePicker', () => ({
  ExpenseDatePicker: ({ value, onChange }: { value: string; onChange: (value: string) => void }) => (
    <input aria-label="Date" value={value} onChange={event => onChange(event.target.value)} />
  ),
}));

const TODAY = '2026-12-29';
// Switching country closes the old rates the day before; they stay enabled and
// the default for the rows they already tax.
const ENDED: TaxRateOption = {
  id: 'old-standard',
  name: 'Old standard',
  rate: 19,
  isDefault: true,
  isEnabled: true,
  validFrom: '2020-01-01',
  validTo: '2026-12-28',
};
const CURRENT: TaxRateOption = {
  id: 'new-standard',
  name: 'New standard',
  rate: 23,
  isDefault: true,
  isEnabled: true,
  validFrom: TODAY,
  validTo: null,
};
const DRAFT: ManualExpenseDraft = {
  amount: '123',
  currency: 'EUR',
  merchant: 'ACME Store - Paper',
  description: '',
  categoryId: 'cat-office',
  taxRateId: '',
};

function renderDrawer(onSubmitManual = vi.fn(async () => undefined)) {
  render(
    <CreateExpenseDrawer
      open
      initialMode="manual"
      categories={[{ id: 'cat-office', name: 'Office supplies' }]}
      taxRates={[ENDED, CURRENT]}
      onClose={() => undefined}
      onSubmitScan={async () => undefined}
      onSubmitManual={onSubmitManual}
    />,
  );
  return onSubmitManual;
}

const taxField = () => document.getElementById('expense-manual-tax') as HTMLElement;

describe('CreateExpenseDrawer tax rates by the expense date (#2176)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${TODAY}T10:00:00`));
  });
  afterEach(() => {
    clearManualPrefill();
    vi.useRealTimers();
  });

  it('offers only the rates in force today, with today\'s default picked', async () => {
    stashManualPrefill(DRAFT);
    renderDrawer();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /next/i }));
    });

    expect(taxField()).toHaveTextContent(CURRENT.name);
    expect(taxField()).not.toHaveTextContent(ENDED.name);
    await act(async () => {
      fireEvent.click(taxField());
    });
    expect(screen.queryByText(ENDED.name)).toBeNull();
    expect(screen.getByRole('button', { name: new RegExp(CURRENT.name) })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('drops a rate picked for another day once the date moves, and sends none', async () => {
    stashManualPrefill({ ...DRAFT, taxRateId: CURRENT.id });
    const onSubmitManual = renderDrawer();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /next/i }));
    });
    expect(taxField()).toHaveTextContent(CURRENT.name);

    await act(async () => {
      fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-20' } });
    });
    expect(taxField()).toHaveTextContent(ENDED.name);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /create .* expense/i }));
    });
    expect(onSubmitManual).toHaveBeenCalledTimes(1);
    const [payload] = onSubmitManual.mock.calls[0] as unknown as [
      { draft: ManualExpenseDraft; date: string },
    ];
    expect(payload.date).toBe('2026-12-20');
    expect(payload.draft.taxRateId).toBe('');
  });
});
