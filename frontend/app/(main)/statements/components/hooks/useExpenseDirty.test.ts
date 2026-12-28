// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { localToday } from '@/app/lib/local-today';
import { clearManualPrefill, stashManualPrefill } from '@/app/lib/manual-expense-prefill';
import {
  createDefaultManualDraft,
  resolveDefaultCurrency,
} from '@/app/lib/statement-expense-drawer';
import { useExpenseDirty } from './useExpenseDirty';

const EMPTY = createDefaultManualDraft('EUR');
const COPY = { ...EMPTY, amount: '6.50', merchant: 'ACME Store' };

type Props = {
  open: boolean;
  manualDraft: typeof EMPTY;
  files?: File[];
  manualDate?: string;
  defaultCurrency?: string | null;
};
const render = (initialProps: Props) =>
  renderHook(
    ({ open, manualDraft, files = [], manualDate = localToday(), defaultCurrency = 'EUR' }: Props) =>
      useExpenseDirty({ open, files, manualDraft, manualDate, defaultCurrency }),
    { initialProps },
  );

describe('useExpenseDirty', () => {
  afterEach(() => clearManualPrefill());

  // #1819 review: Duplicate opened the drawer filled in, and Back asked about changes nobody made.
  it('counts a duplicated row as it opened, not as an edit', () => {
    stashManualPrefill(COPY);
    // The form fills itself in an effect, a render after it opens.
    const { result, rerender } = render({ open: true, manualDraft: EMPTY });
    rerender({ open: true, manualDraft: COPY });
    expect(result.current).toBe(false);

    rerender({ open: true, manualDraft: { ...COPY, amount: '7.00' } });
    expect(result.current).toBe(true);
  });

  it('counts a typed amount, a picked file and another date on an empty form', () => {
    const { result, rerender } = render({ open: true, manualDraft: EMPTY });
    expect(result.current).toBe(false);

    rerender({ open: true, manualDraft: { ...EMPTY, amount: '12.50' } });
    expect(result.current).toBe(true);

    rerender({ open: true, manualDraft: EMPTY, files: [new File(['x'], 'receipt.jpg')] });
    expect(result.current).toBe(true);

    rerender({ open: true, manualDraft: EMPTY, manualDate: '2020-01-01' });
    expect(result.current).toBe(true);
  });

  // #1819 review: a cold load of the "Add expense" shortcut opened the form before the
  // workspace currency arrived; the form then reloaded itself in it, and Back asked.
  it('stays clean when the form reloads itself in the workspace currency', () => {
    const fallback = createDefaultManualDraft(resolveDefaultCurrency(null));
    expect(fallback.currency).not.toBe(EMPTY.currency);
    const { result, rerender } = render({ open: true, manualDraft: fallback, defaultCurrency: null });
    expect(result.current).toBe(false);

    rerender({ open: true, manualDraft: EMPTY, defaultCurrency: 'EUR' });
    expect(result.current).toBe(false);

    rerender({ open: true, manualDraft: { ...EMPTY, amount: '3.20' }, defaultCurrency: 'EUR' });
    expect(result.current).toBe(true);
  });

  // The form takes its date when the page mounts; opened after midnight it still shows that day.
  it("takes the form's own date as it opened, not today's", () => {
    const yesterday = '2026-01-14';
    const { result, rerender } = render({ open: true, manualDraft: EMPTY, manualDate: yesterday });
    expect(result.current).toBe(false);

    rerender({ open: true, manualDraft: EMPTY, manualDate: '2026-01-15' });
    expect(result.current).toBe(true);
  });
});
