// @vitest-environment jsdom
import { render, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type ApprovalResult, useHeldToasts } from './useHeldToasts';

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('react-hot-toast', () => ({ default: toast }));
vi.mock('@/app/i18n', () => ({
  useLocale: () => ({ locale: 'en' }),
  useIntlayer: () => ({
    labels: {
      confirmAllHeldOne: { value: '{{count}} row not confirmed: this statement is waiting for your check.' },
      confirmAllHeldFew: { value: '{{count}} rows not confirmed: this statement is waiting for your check.' },
      confirmAllHeldMany: { value: '{{count}} rows not confirmed: this statement is waiting for your check.' },
      heldStatementsOne: { value: '{{count}} row not confirmed: their statements ({{statements}}) wait:' },
      heldStatementsFew: { value: '{{count}} rows not confirmed: their statements ({{statements}}) wait:' },
      heldStatementsMany: { value: '{{count}} rows not confirmed: their statements ({{statements}}) wait:' },
      heldWithheldMoreOne: { value: 'and {{count}} more you can’t open' },
      heldWithheldMoreFew: { value: 'and {{count}} more you can’t open' },
      heldWithheldMoreMany: { value: 'and {{count}} more you can’t open' },
      heldOnWithheldOne: { value: '{{count}} row not confirmed: on statements you can’t open ({{statements}}).' },
      heldOnWithheldFew: { value: '{{count}} rows not confirmed: on statements you can’t open ({{statements}}).' },
      heldOnWithheldMany: { value: '{{count}} rows not confirmed: on statements you can’t open ({{statements}}).' },
      openHeldStatement: { value: 'Open statement: {{name}}' },
      receiptRowHeld: { value: 'Receipt attached. The bank row stays unconfirmed.' },
    },
  }),
}));

const statements = {
  card: { id: 'stmt-card', name: 'acme-card.csv' },
  bank: { id: 'stmt-bank', name: 'acme-bank.pdf' },
};

describe('useHeldToasts', () => {
  beforeEach(() => vi.clearAllMocks());
  const toasts = () => renderHook(() => useHeldToasts()).result.current;
  const show = (result: ApprovalResult) => toasts().approval(result, 'Approved {{count}}');
  /** The held toast as the reader sees it: its text and where its links go. */
  const heldToast = () => {
    const { container } = render(<>{toast.error.mock.calls[0][0] as ReactNode}</>);
    const links = [...container.querySelectorAll('a')].map(a => [a.textContent, a.getAttribute('href')]);
    return { text: container.textContent, links };
  };

  it('says how many rows were confirmed when none waited', () => {
    show({ approved: 2, held: 0, heldStatements: [] });
    expect(toast.success).toHaveBeenCalledWith('Approved 2');
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('names the one statement that kept rows waiting and links to it, claiming no confirmation', () => {
    show({ approved: 0, held: 3, heldStatements: [statements.card] });

    expect(toast.success).not.toHaveBeenCalled();
    expect(heldToast()).toEqual({
      text: '3 rows not confirmed: this statement is waiting for your check. Open statement: acme-card.csv',
      links: [['Open statement: acme-card.csv', '/statements/stmt-card/edit']],
    });
  });

  it('counts several statements and links each by its file (#1770)', () => {
    show({ approved: 1, held: 2, heldStatements: [statements.card, statements.bank] });

    expect(toast.success).toHaveBeenCalledWith('Approved 1');
    expect(heldToast()).toEqual({
      text: '2 rows not confirmed: their statements (2) wait: acme-card.csv, acme-bank.pdf',
      links: [
        ['acme-card.csv', '/statements/stmt-card/edit'],
        ['acme-bank.pdf', '/statements/stmt-bank/edit'],
      ],
    });
  });

  it('counts a statement the reader may not open with the ones it links, never as the linked one (#1770)', () => {
    show({ approved: 0, held: 2, heldStatements: [statements.card], heldStatementsWithheld: 1 });

    expect(heldToast()).toEqual({
      text: '2 rows not confirmed: their statements (2) wait: acme-card.csv and 1 more you can’t open',
      links: [['acme-card.csv', '/statements/stmt-card/edit']],
    });
  });

  it('says rows sit on statements the reader may not open, with no link', () => {
    show({ approved: 0, held: 3, heldStatements: [], heldStatementsWithheld: 2 });

    expect(heldToast()).toEqual({
      text: '3 rows not confirmed: on statements you can’t open (2).',
      links: [],
    });
  });

  it('says when a receipt’s bank row stays waiting, and nothing otherwise', () => {
    expect(toasts().receipt({ rowHeld: false })).toBe(false);
    expect(toast.success).not.toHaveBeenCalled();

    expect(toasts().receipt({ rowHeld: true })).toBe(true);
    expect(toast.success).toHaveBeenCalledWith(
      'Receipt attached. The bank row stays unconfirmed.',
      expect.anything(),
    );
  });
});
