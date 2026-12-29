// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/app/i18n', async () => {
  const english = (dictionary: { content: Record<string, unknown> }) =>
    Object.fromEntries(
      Object.entries(dictionary.content).map(([key, entry]) => [
        key,
        { value: (entry as { translation?: Record<string, string> }).translation?.en },
      ]),
    );
  const dateNote = await vi.importActual<{ default: { content: Record<string, unknown> } }>(
    '@/app/components/receipts/receipt-date-note.content',
  );
  const issues = await vi.importActual<{ default: { content: Record<string, unknown> } }>(
    './receipt-issues.content',
  );
  const dictionaries: Record<string, unknown> = {
    receiptDateNote: english(dateNote.default),
    receiptIssues: english(issues.default),
  };
  return { useIntlayer: (key: string) => dictionaries[key], useLocale: () => ({ locale: 'en' }) };
});

import { useReceiptIssueLabel } from './receipt-issue-label';

describe('useReceiptIssueLabel', () => {
  afterEach(() => window.localStorage.removeItem('user'));

  it.each(['dmy', 'mdy'])(
    'names the other reading of a date with the month in words (%s)',
    dateFormat => {
      window.localStorage.setItem('user', JSON.stringify({ dateFormat }));
      const { result } = renderHook(() => useReceiptIssueLabel());

      expect(result.current('date_order_guessed:2026-07-08:2026-08-07')).toBe(
        'date could also be August 7, 2026',
      );
    },
  );

  it('keeps the fixed labels and shows anything else as it is', () => {
    const { result } = renderHook(() => useReceiptIssueLabel());

    expect(result.current('missing_amount')).toBe('no amount');
    expect(result.current('Line items sum (52.00) does not match')).toBe(
      'Line items sum (52.00) does not match',
    );
  });
});
