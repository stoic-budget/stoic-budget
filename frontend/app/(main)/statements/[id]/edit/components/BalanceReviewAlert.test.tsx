// @vitest-environment jsdom
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BalanceReviewAlert } from './BalanceReviewAlert';

const post = vi.fn();
vi.mock('@/app/lib/api', () => ({ default: { post: (...args: unknown[]) => post(...args) } }));
vi.mock('@/app/components/PDFPreviewModal', () => ({
  PDFPreviewModal: ({ isOpen, teach }: { isOpen: boolean; teach?: boolean }) =>
    isOpen ? <div data-testid="preview-modal">{teach ? 'teach' : 'view'}</div> : null,
}));

const labels = {
  title: 'Balance does not reconcile',
  description: 'This statement stays out of analytics until you confirm the discrepancy.',
  counted: {
    some: {
      one: '{{count}} row of this statement is already confirmed and counts in analytics.',
      few: '{{count}} rows of this statement are already confirmed and count in analytics.',
      many: '{{count}} rows of this statement are already confirmed and count in analytics.',
    },
    all: {
      one: 'The only row of this statement is already confirmed and counts in analytics.',
      few: 'All {{count}} rows of this statement are already confirmed and count in analytics.',
      many: 'All {{count}} rows of this statement are already confirmed and count in analytics.',
    },
  },
  expected: 'Expected',
  actual: 'Reported',
  difference: 'Difference',
  confirm: 'Confirm discrepancy',
  confirmFailed: 'Failed to confirm the discrepancy',
  checksTitle: 'The statement may have been misread',
  checks: {
    chain: 'The running balance breaks at the row of {date}.',
    credits: 'Money in does not match the total the statement prints.',
    debits: 'Money out does not match the total the statement prints.',
    opening: 'The opening balance does not match the one the statement prints.',
    closing: 'The closing balance does not match the one the statement prints.',
    dates: 'A row dated {date} falls outside the statement period.',
    sides: 'This file does not show which amounts are money in and which are money out.',
    cardSides: 'On this credit card the purchases may have been read as money in.',
  },
};

const parsingDetails = {
  validation: {
    passed: false,
    balanceCheck: { expectedEnd: 1100, actualEnd: 1500, difference: 400, tolerance: 0.01 },
  },
};

describe('BalanceReviewAlert', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    post.mockReset();
    post.mockResolvedValue({});
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (props: Partial<React.ComponentProps<typeof BalanceReviewAlert>> = {}) =>
    act(async () => {
      root.render(
        <BalanceReviewAlert
          statement={{
            id: 'stmt-1',
            fileName: 'statement.pdf',
            fileType: 'pdf',
            status: 'needs_review',
          }}
          parsingDetails={parsingDetails}
          labels={labels}
          formatNumber={n => String(n ?? '—')}
          onConfirmed={vi.fn()}
          {...props}
        />,
      );
    });

  const clickConfirm = () =>
    act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="confirm-balance-button"]')?.click();
    });

  it('names the rows confirmed before the hold, which count, instead of saying none do (#1770)', async () => {
    const statement = { id: 'stmt-1', fileName: 'statement.pdf', fileType: 'pdf', status: 'needs_review' };
    const confirmed = { isVerified: true };
    await render({
      statement: {
        ...statement,
        rows: [confirmed, confirmed, { isVerified: false }, { isVerified: true, isDuplicate: true }],
      },
    });

    expect(container.textContent).toContain(
      '2 rows of this statement are already confirmed and count in analytics.',
    );
    expect(container.textContent).not.toContain(labels.description);

    await render({ statement: { ...statement, rows: [{ isVerified: false }] } });
    expect(container.textContent).toContain(labels.description);
  });

  it('says plainly when every row of the statement counts already (#1770)', async () => {
    const statement = { id: 'stmt-1', fileName: 'statement.pdf', fileType: 'pdf', status: 'needs_review' };
    const confirmed = { isVerified: true };
    // A duplicate never counts, so it does not keep "all" from being true.
    await render({
      statement: { ...statement, rows: [confirmed, confirmed, confirmed, { isDuplicate: true }] },
    });

    expect(container.textContent).toContain(
      'All 3 rows of this statement are already confirmed and count in analytics.',
    );
    expect(container.textContent).not.toContain('The other rows');
  });

  it('shows the discrepancy figures so the user can judge before confirming', async () => {
    await render();

    expect(container.textContent).toContain('Balance does not reconcile');
    expect(container.textContent).toContain('1100');
    expect(container.textContent).toContain('1500');
    expect(container.textContent).toContain('400');
  });

  it("says which of the parser's checks failed, where, and the figures that disagree", async () => {
    await render({
      parsingDetails: {
        validation: { passed: false, reasonCodes: ['balance_chain', 'printed_totals'] },
        checks: [
          { code: 'section_totals', passed: true },
          {
            code: 'balance_chain',
            passed: false,
            detail: { row: 2, date: '15/02/2025', expected: 1110, actual: 1050 },
          },
          { code: 'printed_totals', passed: false, detail: { side: 'debits', expected: 50.25, actual: 50 } },
        ],
      },
    });

    expect(container.textContent).toContain('The statement may have been misread');
    expect(container.textContent).not.toContain('Balance does not reconcile');
    expect(container.textContent).toContain('The running balance breaks at the row of 15/02/2025.');
    expect(container.textContent).toContain('1110');
    expect(container.textContent).toContain('Money out does not match the total the statement prints.');
    expect(container.textContent).not.toContain('Money in does not match');
  });

  it('says when a file does not show money in or out (#1133)', async () => {
    await render({
      statement: { id: 'stmt-1', fileName: 'export.csv', fileType: 'csv', status: 'needs_review' },
      parsingDetails: {
        validation: { passed: false, reasonCodes: ['amount_sides'] },
        checks: [{ code: 'amount_sides', passed: false }],
      },
    });

    expect(container.textContent).toContain('The statement may have been misread');
    expect(container.textContent).toContain(
      'This file does not show which amounts are money in and which are money out.',
    );
  });

  it("says when a card's purchases look like money in (#1133)", async () => {
    await render({
      statement: { id: 'stmt-1', fileName: 'card.csv', fileType: 'csv', status: 'needs_review' },
      parsingDetails: {
        validation: { passed: false, reasonCodes: ['amount_sides'] },
        checks: [{ code: 'amount_sides', passed: false, detail: { side: 'credits' } }],
      },
    });

    expect(container.textContent).toContain('On this credit card the purchases may have been read as money in.');
    expect(container.textContent).not.toContain('This file does not show');
  });

  it('asks which mark is the decimal one when the file left it open (#1139)', async () => {
    await render({
      statement: { id: 'stmt-1', fileName: 'tnd.csv', fileType: 'csv', status: 'needs_review' },
      parsingDetails: {
        validation: { passed: false, reasonCodes: ['decimal_mark'] },
        checks: [{ code: 'decimal_mark', passed: false, detail: { example: '12,345' } }],
      },
    });

    expect(container.querySelector('[data-testid="decimal-mark-question"]')?.textContent).toContain(
      'Read 12,345 as 12.345 (decimals)',
    );
  });

  it('renders nothing for a statement that is not awaiting review', async () => {
    await render({
      statement: { id: 'stmt-1', fileName: 'statement.pdf', fileType: 'pdf', status: 'completed' },
    });

    expect(container.textContent).toBe('');
  });

  it('confirms via the API and tells the page to refresh', async () => {
    const onConfirmed = vi.fn();
    await render({ onConfirmed });
    await clickConfirm();

    expect(post).toHaveBeenCalledWith('/statements/stmt-1/confirm-balance');
    expect(onConfirmed).toHaveBeenCalled();
  });

  it('surfaces a failure and does not refresh the page', async () => {
    const onConfirmed = vi.fn();
    post.mockRejectedValueOnce(new Error('403'));
    await render({ onConfirmed });
    await clickConfirm();

    expect(container.textContent).toContain('Failed to confirm the discrepancy');
    expect(onConfirmed).not.toHaveBeenCalled();
  });

  it('offers teaching the layout beside confirming when the reading may be wrong', async () => {
    const teachButton = () => container.querySelector('[data-testid="teach-layout-button"]');
    const reasons = (code: string) => ({
      parsingDetails: { validation: { passed: false, reasonCodes: [code] } },
    });
    await render(reasons('dates_in_period'));
    expect(teachButton()).toBeNull();

    // A balance that does not reconcile usually means rows the parser missed.
    await render(reasons('balance_mismatch'));
    expect(teachButton()).not.toBeNull();
    expect(container.querySelector('[data-testid="confirm-balance-button"]')).not.toBeNull();

    await render(reasons('balance_chain'));
    await act(async () => (teachButton() as HTMLButtonElement).click());
    expect(container.querySelector('[data-testid="preview-modal"]')?.textContent).toBe('teach');
  });

  it('still renders when the backend reported no balance figures', async () => {
    await render({ parsingDetails: { validation: { passed: false } } });

    expect(container.textContent).toContain('Balance does not reconcile');
    expect(container.querySelector('[data-testid="confirm-balance-button"]')).not.toBeNull();
  });
});
