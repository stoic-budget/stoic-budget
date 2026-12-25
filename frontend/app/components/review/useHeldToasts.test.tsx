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
      heldStatementHidden: { value: 'a statement with its name hidden' },
      openHiddenStatement: { value: 'Open statement (its name is hidden)' },
      heldRowsWaitingOne: { value: '{{count}} row not confirmed.' },
      heldRowsWaitingFew: { value: '{{count}} rows not confirmed.' },
      heldRowsWaitingMany: { value: '{{count}} rows not confirmed.' },
      heldTrashOnlyOne: { value: 'The statement is in the trash: restore it.' },
      heldTrashOnlyFew: { value: 'The statements ({{count}}) are in the trash: restore them.' },
      heldTrashOnlyMany: { value: 'The statements ({{count}}) are in the trash: restore them.' },
      heldTrashMoreOne: { value: 'and {{count}} in the trash: restore it' },
      heldTrashMoreFew: { value: 'and {{count}} in the trash: restore them' },
      heldTrashMoreMany: { value: 'and {{count}} in the trash: restore them' },
      openHeldStatement: { value: 'Open statement: {{name}}' },
      receiptRowHeld: { value: 'Receipt attached. The bank row stays unconfirmed.' },
    },
  }),
}));

const statements = {
  card: { id: 'stmt-card', name: 'acme-card.csv' },
  bank: { id: 'stmt-bank', name: 'acme-bank.pdf' },
  hidden: { id: 'stmt-hidden', name: null },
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

  it('links a statement whose name another member keeps private, under a neutral label', () => {
    show({ approved: 0, held: 2, heldStatements: [statements.hidden], heldStatementsInTrash: 0 });

    expect(heldToast()).toEqual({
      text: '2 rows not confirmed: this statement is waiting for your check. Open statement (its name is hidden)',
      links: [['Open statement (its name is hidden)', '/statements/stmt-hidden/edit']],
    });
  });

  it('counts a statement with a hidden name with the named ones, and links it too', () => {
    show({ approved: 0, held: 2, heldStatements: [statements.card, statements.hidden] });

    expect(heldToast()).toEqual({
      text: '2 rows not confirmed: their statements (2) wait: acme-card.csv, a statement with its name hidden',
      links: [
        ['acme-card.csv', '/statements/stmt-card/edit'],
        ['a statement with its name hidden', '/statements/stmt-hidden/edit'],
      ],
    });
  });

  it('says the one statement is in the trash, with no page to press anything on', () => {
    show({ approved: 0, held: 2, heldStatements: [], heldStatementsInTrash: 1 });

    expect(heldToast()).toEqual({
      text: '2 rows not confirmed. The statement is in the trash: restore it.',
      links: [],
    });
  });

  it('counts several statements in the trash', () => {
    show({ approved: 0, held: 3, heldStatements: [], heldStatementsInTrash: 2 });

    expect(heldToast()).toEqual({
      text: '3 rows not confirmed. The statements (2) are in the trash: restore them.',
      links: [],
    });
  });

  it('links the statements that open and counts the one in the trash with them (#1770)', () => {
    show({ approved: 0, held: 3, heldStatements: [statements.hidden], heldStatementsInTrash: 1 });

    expect(heldToast()).toEqual({
      text: '3 rows not confirmed: their statements (2) wait: a statement with its name hidden and 1 in the trash: restore it',
      links: [['a statement with its name hidden', '/statements/stmt-hidden/edit']],
    });
  });

  it('counts several in the trash beside several linked ones', () => {
    show({
      approved: 1,
      held: 5,
      heldStatements: [statements.card, statements.bank],
      heldStatementsInTrash: 2,
    });

    expect(heldToast()).toEqual({
      text: '5 rows not confirmed: their statements (4) wait: acme-card.csv, acme-bank.pdf and 2 in the trash: restore them',
      links: [
        ['acme-card.csv', '/statements/stmt-card/edit'],
        ['acme-bank.pdf', '/statements/stmt-bank/edit'],
      ],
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
