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

async function typeAndContinue(typed: string) {
  render(
    <CreateExpenseDrawer
      open
      initialMode="manual"
      defaultCurrency="EUR"
      categories={[{ id: 'cat-home', name: 'Home' }]}
      taxRates={[]}
      onClose={() => undefined}
      onSubmitScan={async () => undefined}
      onSubmitManual={async () => undefined}
    />,
  );
  const field = screen.getByLabelText(/amount/i);
  const row = field.closest('label');
  fireEvent.change(field, { target: { value: typed } });
  // The amount step's currency sign, before or after the typed figure.
  const sign = row?.querySelector('span')?.textContent ?? '';
  const signAfter = row?.lastElementChild?.tagName === 'SPAN';
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
  });
  return { sign, signAfter };
}

afterEach(() => {
  cleanup();
  ui.locale = 'en';
});

describe('CreateExpenseDrawer amount in the app language (#1744)', () => {
  it.each([
    ['en', '1234.56', '€1,234.56', false],
    ['de', '1.234,56', `1.234,56${NBSP}€`, true],
    ['fr', '1234,56', `1${NNBSP}234,56${NBSP}€`, true],
  ])('in %s, "%s" reads as %s on the details step and its button', async (locale, typed, shown, after) => {
    ui.locale = locale;
    const { sign, signAfter } = await typeAndContinue(typed);

    expect(sign).toBe('€');
    expect(signAfter).toBe(after);
    expect(document.getElementById('expense-manual-amount-edit')?.textContent).toBe(shown);
    expect(screen.getByRole('button', { name: `Create ${shown} expense` })).toBeTruthy();
  });
});
