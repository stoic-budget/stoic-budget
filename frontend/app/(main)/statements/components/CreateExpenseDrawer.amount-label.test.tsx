// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CreateExpenseDrawer from './CreateExpenseDrawer';

vi.mock('./ExpenseAccountField', () => ({ ExpenseAccountField: () => null }));
vi.mock('./RecentEntryChips', () => ({ RecentEntryChips: () => null }));
vi.mock('./ScanImportLinks', () => ({ ScanImportLinks: () => null }));
vi.mock('@/app/hooks/useIsMobile', () => ({ useIsMobile: () => false }));
vi.mock('@mui/x-date-pickers/DatePicker', () => ({
  DatePicker: () => <input aria-label="Date" readOnly />,
}));

// The words stay English; only the number format follows the locale under test.
const ui = vi.hoisted(() => ({ locale: 'en' }));
vi.mock('@/app/i18n', async importOriginal => {
  const actual = await importOriginal<typeof import('@/app/i18n')>();
  return {
    ...actual,
    useLocale: () => ({ ...actual.useLocale(), locale: ui.locale }),
  };
});

// Intl's spaces: a no-break one before "€" in German and French, a narrow one grouping French thousands.
const NBSP = ' ';
const NNBSP = ' ';

function renderDrawer(currency = 'EUR') {
  render(
    <CreateExpenseDrawer
      open
      initialMode="manual"
      defaultCurrency={currency}
      categories={[{ id: 'cat-home', name: 'Home' }]}
      taxRates={[]}
      onClose={() => undefined}
      onSubmitScan={async () => undefined}
      onSubmitManual={async () => undefined}
    />,
  );
}

async function typeAndContinue(typed: string, currency = 'EUR') {
  renderDrawer(currency);
  const field = screen.getByLabelText(/amount/i);
  const row = field.closest('label');
  fireEvent.change(field, { target: { value: typed } });
  // The amount step's row: the typed figure and its one currency sign, in reading order.
  const parts = [...(row?.children ?? [])].map(node =>
    node === field ? 'figure' : (node.textContent ?? ''),
  );
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
  });
  return parts;
}

afterEach(() => {
  cleanup();
  ui.locale = 'en';
});

describe('CreateExpenseDrawer amount in the app language (#1744)', () => {
  it.each([
    ['en', 'EUR', '1234.56', '€1,234.56', ['€', 'figure']],
    ['de', 'EUR', '1.234,56', `1.234,56${NBSP}€`, ['figure', '€']],
    ['fr', 'EUR', '1234,56', `1${NNBSP}234,56${NBSP}€`, ['figure', '€']],
    ['en', 'CAD', '1234.56', 'CA$1,234.56', ['CA$', 'figure']],
    ['fr', 'CAD', '1234,56', `1${NNBSP}234,56${NBSP}$CA`, ['figure', '$CA']],
  ])('in %s with %s, "%s" reads as %s on both steps and the button', async (locale, currency, typed, shown, row) => {
    ui.locale = locale;
    const parts = await typeAndContinue(typed, currency);

    // One sign, on the side the language writes it, the same sign the details step shows.
    expect(parts).toEqual(row);
    expect(document.getElementById('expense-manual-amount-edit')?.textContent).toBe(shown);
    expect(screen.getByRole('button', { name: `Create ${shown} expense` })).toBeTruthy();
  });

  it('keeps Next unavailable for an amount stored as zero', () => {
    renderDrawer();
    fireEvent.change(screen.getByLabelText(/amount/i), { target: { value: '0.0000001' } });

    expect(screen.getByRole('button', { name: /next/i })).toHaveProperty('disabled', true);
  });
});
