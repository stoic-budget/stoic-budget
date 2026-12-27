import { payeeRowOf } from '@/common/utils/repayment-payee.util';
import type { Transaction } from '@/entities/transaction.entity';

const viewer = 'member-1';
const store = 'ACME Store';
const repayer = 'Member One';

const row = (fields: Partial<Transaction>) =>
  ({ isPrivate: false, ownerMemberId: null, counterpartyName: repayer, ...fields }) as Transaction;

describe('payeeRowOf', () => {
  it('files a repayment under the expense it pays back', () => {
    const expense = row({ counterpartyName: store });
    expect(payeeRowOf(row({ reimbursementOf: expense }), viewer).counterpartyName).toBe(store);
  });

  it('keeps a row that pays nothing back under its own payee', () => {
    expect(payeeRowOf(row({}), viewer).counterpartyName).toBe(repayer);
  });

  it("names another member's private expense by the placeholder", () => {
    const expense = row({ counterpartyName: store, isPrivate: true, ownerMemberId: 'member-2' });
    expect(payeeRowOf(row({ reimbursementOf: expense }), viewer).counterpartyName).toBe('—');
  });

  it("reads the viewer's own private expense as it is", () => {
    const expense = row({ counterpartyName: store, isPrivate: true, ownerMemberId: viewer });
    expect(payeeRowOf(row({ reimbursementOf: expense }), viewer).counterpartyName).toBe(store);
  });

  it("keeps another member's private repayment where it is, tying it to no merchant", () => {
    const expense = row({ counterpartyName: store });
    const repayment = row({
      reimbursementOf: expense,
      isPrivate: true,
      ownerMemberId: 'member-2',
      counterpartyName: '—',
    });
    expect(payeeRowOf(repayment, viewer)).toBe(repayment);
  });
});
