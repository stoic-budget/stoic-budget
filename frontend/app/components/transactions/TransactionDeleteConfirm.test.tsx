// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '@/app/test/query-wrapper';
import content from './detailsDrawer.content';
import { TransactionDeleteConfirm } from './TransactionDeleteConfirm';
import type { Transaction } from './types';

const api = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/app/lib/api', () => ({ default: api, apiBaseUrl: '/api/v1' }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));

/** The drawer's English strings, as the app shows them. */
vi.mock('@/app/i18n', async () => {
  const { value } = await import('@/app/components/dashboard/__tests__/intlayer-mock');
  const { default: drawer } = await import('./detailsDrawer.content');
  const sheet = Object.fromEntries(
    Object.entries(drawer.content.sheet).map(([key, node]) => [
      key,
      value((node as unknown as { translation: { en: string } }).translation.en),
    ]),
  );
  const dictionary = { sheet, transfer: { cancel: value('Cancel') } };
  return { useIntlayer: () => dictionary, useLocale: () => ({ locale: 'en' }) };
});

const CHECKING = 'Checking Example';
const SAVINGS = 'Savings Example';

function leg(overrides: Record<string, unknown> = {}) {
  return {
    id: 'tx-out',
    amount: '500.00',
    currency: 'USD',
    side: 'out',
    account: CHECKING,
    countsAs: 'spending',
    inReview: false,
    ...overrides,
  };
}

function row(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 'tx-in',
    transactionDate: '2026-04-01',
    counterpartyName: 'From checking',
    paymentPurpose: '',
    debit: 0,
    credit: 500,
    amount: 500,
    transactionType: 'income',
    currency: 'USD',
    transferPairId: 'pair-1',
    transferPairKind: 'transfer',
    ...overrides,
  };
}

function renderConfirm(transaction: Transaction) {
  const onDelete = vi.fn();
  renderWithQuery(
    <TransactionDeleteConfirm
      transaction={transaction}
      busy={false}
      onCancel={vi.fn()}
      onDelete={onDelete}
    />,
  );
  return { onDelete };
}

const note = () => document.querySelector('.seneca-tx-footer__note');
const notes = () =>
  [...document.querySelectorAll('.seneca-tx-footer__note')].map(node => node.textContent);

/** The preview's answer, nothing around the row unless given. */
function answer(parts: Record<string, unknown>) {
  return {
    data: {
      writable: true,
      released: [],
      deletedWith: [],
      feesDeleted: [],
      repaymentsCounting: [],
      repaymentsReleased: [],
      ...parts,
    },
  };
}

describe('TransactionDeleteConfirm', () => {
  beforeEach(() => {
    api.get.mockReset();
  });

  it('says the out leg stays and will count as spending', async () => {
    api.get.mockResolvedValue(answer({ released: [leg()] }));
    renderConfirm(row());

    await waitFor(() =>
      expect(note()).toHaveTextContent(
        `The transaction linked to this one, −$500.00 in ${CHECKING}, stays and will count as spending.`,
      ),
    );
    expect(api.get).toHaveBeenCalledWith(
      '/transactions/tx-in/delete-preview',
      expect.anything(),
    );
  });

  it('says the in leg stays and will count as income', async () => {
    api.get.mockResolvedValue(
      answer({ released: [leg({ id: 'tx-in', side: 'in', account: SAVINGS, countsAs: 'income' })] }),
    );
    renderConfirm(row({ id: 'tx-out', transactionType: 'expense', debit: 500, credit: 0 }));

    await waitFor(() =>
      expect(note()).toHaveTextContent(
        `The transaction linked to this one, +$500.00 in ${SAVINGS}, stays and will count as income.`,
      ),
    );
  });

  it('says a leg that counts nowhere stays, unlinked and in no total', async () => {
    api.get.mockResolvedValue(answer({ released: [leg({ countsAs: null })] }));
    renderConfirm(row());

    await waitFor(() =>
      expect(note()).toHaveTextContent(
        'stays, no longer linked, and counts in no income or spending total.',
      ),
    );
  });

  it('says a leg still waiting to be confirmed counts in no total until then', async () => {
    api.get.mockResolvedValue(answer({ released: [leg({ countsAs: null, inReview: true })] }));
    renderConfirm(row());

    await waitFor(() =>
      expect(note()).toHaveTextContent(
        'stays, no longer linked, and counts in no total while it waits to be confirmed.',
      ),
    );
  });

  it('names the fee deleted too and the repayments that start to count', async () => {
    api.get.mockResolvedValue(
      answer({
        released: [leg()],
        feesDeleted: [leg({ id: 'fee-1', amount: '2.00', account: null, countsAs: null })],
        repaymentsCounting: [
          leg({ id: 'rep-1', amount: '100.00', side: 'in', account: SAVINGS, countsAs: 'refund' }),
        ],
      }),
    );
    renderConfirm(row());

    await waitFor(() => expect(notes()).toHaveLength(3));
    expect(notes()[1]).toBe('The transfer fee booked beside it, −$2.00, is deleted too.');
    expect(notes()[2]).toBe(
      `A repayment of the linked transaction, +$100.00 in ${SAVINGS}, will then count as a refund, lowering spending.`,
    );
  });

  it("names this row's own repayments, which then count as income or as a refund", async () => {
    api.get.mockResolvedValue(
      answer({
        released: [leg({ id: 'tx-in', side: 'in', account: SAVINGS, countsAs: 'income' })],
        repaymentsReleased: [
          leg({ id: 'rep-1', amount: '100.00', side: 'in', account: SAVINGS, countsAs: 'income' }),
          leg({ id: 'rep-2', amount: '20.00', side: 'in', account: CHECKING, countsAs: 'refund' }),
        ],
      }),
    );
    renderConfirm(row({ id: 'tx-out', transactionType: 'expense', debit: 400, credit: 0 }));

    await waitFor(() => expect(notes()).toHaveLength(3));
    expect(notes()[1]).toBe(
      `A repayment of this transaction, +$100.00 in ${SAVINGS}, will then count as income.`,
    );
    expect(notes()[2]).toBe(
      `A repayment of this transaction, +$20.00 in ${CHECKING}, will then count as a refund, lowering spending.`,
    );
  });

  it("says plainly when the row is not this person's to delete, and keeps Delete off", async () => {
    api.get.mockResolvedValue(answer({ writable: false }));
    renderConfirm(row());

    await waitFor(() =>
      expect(note()).toHaveTextContent(
        'You can’t delete this: it, or the transaction linked to it, is another member’s private transaction.',
      ),
    );
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
  });

  it('says the leg booked by "transfer to account" is deleted with it', async () => {
    api.get.mockResolvedValue({
      ...answer({ deletedWith: [leg({ side: 'in', account: 'Cash Example', countsAs: null })] }),
    });
    renderConfirm(row());

    await waitFor(() =>
      expect(note()).toHaveTextContent(
        'The transaction linked to this one, +$500.00 in Cash Example, is deleted with it.',
      ),
    );
  });

  it('keeps Delete off until it knows what happens to the other leg', async () => {
    let resolveAnswer: (value: unknown) => void = () => {};
    api.get.mockReturnValue(new Promise(resolve => (resolveAnswer = resolve)));
    const { onDelete } = renderConfirm(row());

    const remove = screen.getByRole('button', { name: 'Delete' });
    expect(remove).toBeDisabled();
    fireEvent.click(remove);
    expect(onDelete).not.toHaveBeenCalled();

    resolveAnswer(answer({ released: [leg()] }));
    await waitFor(() => expect(remove).toBeEnabled());
    fireEvent.click(remove);
    expect(onDelete).toHaveBeenCalled();
  });

  it('says it could not check the other leg when the question fails, and still lets Delete go', async () => {
    api.get.mockRejectedValue(new Error('offline'));
    const { onDelete } = renderConfirm(row());

    await waitFor(() =>
      expect(note()).toHaveTextContent(
        'Could not check what happens to the transaction linked to this one.',
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onDelete).toHaveBeenCalled();
  });

  it('asks nothing more for a row with no pair', () => {
    const { onDelete } = renderConfirm(row({ transferPairId: null, transferPairKind: null }));

    expect(screen.getByText('Delete this transaction?')).toBeInTheDocument();
    expect(note()).toBeNull();
    expect(api.get).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onDelete).toHaveBeenCalled();
  });
});

describe('the other-leg sentences', () => {
  const sheet = content.content.sheet as unknown as Record<
    string,
    { translation: Record<string, string> }
  >;

  it('are written for every language, each with the leg in it', () => {
    const sentences = [
      'deleteLinkedSpending',
      'deleteLinkedIncome',
      'deleteLinkedRefund',
      'deleteLinkedUnlinked',
      'deleteLinkedGoes',
      'deleteLinkedInReview',
      'deleteFeeGoes',
      'deleteRepaymentCounts',
    ];
    expect(Object.keys(sheet.deleteLinkedUnknown.translation)).toHaveLength(35);
    expect(Object.keys(sheet.deleteNotYours.translation)).toHaveLength(35);
    const languages = Object.keys(sheet.deleteQuestion.translation);
    expect(languages).toHaveLength(35);
    for (const key of sentences) {
      expect(Object.keys(sheet[key].translation).sort()).toEqual([...languages].sort());
      for (const text of Object.values(sheet[key].translation)) {
        expect(text.split('{{leg}}')).toHaveLength(2);
      }
    }
    for (const text of Object.values(sheet.deletePairLeg.translation)) {
      expect(text).toContain('{{amount}}');
      expect(text).toContain('{{account}}');
    }
  });
});
