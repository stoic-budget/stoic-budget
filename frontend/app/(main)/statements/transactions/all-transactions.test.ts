import { describe, expect, it } from 'vitest';
import {
  directionOf,
  documentHrefOf,
  type ListedRow,
  monthBounds,
  OTHER_SLICE,
  paymentTypeFromParams,
  listPeriodFromParams,
  periodFromParams,
  periodRange,
  rollUpSlices,
  rowSides,
  signedAmount,
} from './all-transactions';

const checking = 'Checking Account';
const savings = 'Savings Account';
const merchant = 'ACME Store - Wireless Buds';

function row(overrides: Partial<ListedRow>): ListedRow {
  return {
    transactionType: 'expense',
    counterpartyName: merchant,
    wallet: { id: 'w-1', name: checking },
    transferPairId: null,
    transferPairKind: null,
    transferPairWallet: null,
    debit: null,
    credit: null,
    amount: null,
    ...overrides,
  } as ListedRow;
}

const params = (query: string) => new URLSearchParams(query);

describe('periodFromParams', () => {
  const now = new Date(2026, 9, 23);
  const startingOn = (day: number) => ({ monthStart: { kind: 'day' as const, day } });

  it('reads one day, what a search hit opens, whatever the workspace month', () => {
    expect(listPeriodFromParams(params('day=2026-09-01'), startingOn(25), now)).toEqual({ kind: 'day', day: '2026-09-01' });
    // Other pages that read a period (Payees) keep months only.
    expect(periodFromParams(params('day=2026-09-01'), undefined, now)).toEqual({ kind: 'month', month: '2026-10' });
    expect(periodRange({ kind: 'day', day: '2026-09-01' }, startingOn(25))).toEqual({ from: '2026-09-01', to: '2026-09-01' });
    // Not a day: the month falls back as before.
    expect(listPeriodFromParams(params('day=2026-09-41'), undefined, now)).toEqual({ kind: 'month', month: '2026-10' });
    expect(listPeriodFromParams(params('all=1&day=2026-09-01'), undefined, now)).toEqual({ kind: 'all' });
  });

  it('reads a valid month and falls back to this one', () => {
    expect(periodFromParams(params('month=2026-07'), undefined, now)).toEqual({ kind: 'month', month: '2026-07' });
    expect(periodFromParams(params('month=2026-13'), undefined, now)).toEqual({ kind: 'month', month: '2026-10' });
    expect(periodFromParams(params(''), undefined, now)).toEqual({ kind: 'month', month: '2026-10' });
  });

  it('falls back to the workspace month today falls in', () => {
    // Months from the 10th: 5 January is still December's (10 Dec – 9 Jan).
    expect(periodFromParams(params(''), startingOn(10), new Date(2027, 0, 5))).toEqual({
      kind: 'month',
      month: '2026-12',
    });
    expect(periodFromParams(params(''), startingOn(10), new Date(2027, 0, 10))).toEqual({
      kind: 'month',
      month: '2027-01',
    });
    // Months from the 16th: 20 December is already January's (16 Dec – 15 Jan).
    expect(periodFromParams(params(''), startingOn(16), new Date(2026, 11, 20))).toEqual({
      kind: 'month',
      month: '2027-01',
    });
    // A month in the address stays as it is.
    expect(periodFromParams(params('month=2026-07'), startingOn(16), new Date(2026, 11, 20))).toEqual({
      kind: 'month',
      month: '2026-07',
    });
  });

  it('shows everything with all=1', () => {
    expect(periodFromParams(params('all=1&month=2026-07'), undefined, now)).toEqual({ kind: 'all' });
  });
});

describe('monthBounds', () => {
  it('ends on the last day, leap years included', () => {
    expect(monthBounds('2026-10')).toEqual({ from: '2026-10-01', to: '2026-10-31' });
    expect(monthBounds('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
  });

  it("is the workspace's own month when it starts on another day", () => {
    const payPeriod = { monthStart: { kind: 'day', day: 15 } } as const;
    expect(monthBounds('2026-02', payPeriod)).toEqual({ from: '2026-02-15', to: '2026-03-14' });
  });
});

describe('rowSides', () => {
  it('sends an expense from the wallet to the counterparty', () => {
    expect(rowSides(row({}))).toEqual({ source: checking, destination: merchant });
  });

  it('brings income from the counterparty into the wallet', () => {
    expect(rowSides(row({ transactionType: 'income' }))).toEqual({
      source: merchant,
      destination: checking,
    });
  });

  it('names a crypto counterparty by the name its address was given', () => {
    const named = 'Cold Storage';
    const transfer = row({
      cryptoWalletId: 'cw-1',
      counterpartyName: '0xabcd…1234',
      payee: { id: 'p-1', name: named },
    });
    expect(rowSides(transfer).destination).toBe(named);
    // A bank row keeps its own descriptor: its payee may be named after something else.
    expect(rowSides(row({ payee: { id: 'p-1', name: named } })).destination).toBe(merchant);
  });

  it("names a transfer's other wallet", () => {
    const leg = row({
      transferPairId: 'pair-1',
      transferPairWallet: { id: 'w-2', name: savings },
    });
    expect(rowSides(leg)).toEqual({ source: checking, destination: savings });
    expect(directionOf(leg)).toBe('transfer');
  });

  it('leaves an unnamed side empty', () => {
    expect(rowSides(row({ wallet: null }))).toEqual({ source: null, destination: merchant });
  });
});

describe('directionOf and signedAmount', () => {
  it('keeps a reimbursement as income', () => {
    expect(
      directionOf(row({ transactionType: 'income', transferPairId: 'p', transferPairKind: 'reimbursement' })),
    ).toBe('income');
  });

  it('signs by debit and credit, else by type', () => {
    expect(signedAmount(row({ debit: '4.94' }))).toBe(-4.94);
    expect(signedAmount(row({ transactionType: 'income', credit: '1861.50' }))).toBe(1861.5);
    expect(signedAmount(row({ transactionType: 'income', amount: '-20.00' }))).toBe(20);
  });
});

describe('rollUpSlices', () => {
  it('sums the smallest into one Other past nine', () => {
    const slices = Array.from({ length: 12 }, (_, index) => ({
      key: `k${index}`,
      name: `Slice ${index}`,
      value: 12 - index,
    }));
    const rolled = rollUpSlices(slices);
    expect(rolled).toHaveLength(9);
    expect(rolled[8]).toEqual({ key: OTHER_SLICE, name: '', value: 4 + 3 + 2 + 1, isOther: true });
  });
});

describe('paymentTypeFromParams', () => {
  it('reads an offered type', () => {
    expect(paymentTypeFromParams(new URLSearchParams('paymentType=card'))).toBe('card');
  });

  it('ignores a type the page does not offer, and a missing one', () => {
    expect(paymentTypeFromParams(new URLSearchParams('paymentType=cash'))).toBeUndefined();
    expect(paymentTypeFromParams(new URLSearchParams(''))).toBeUndefined();
  });
});

describe('documentHrefOf', () => {
  it('opens the statement, and offers nothing for a row with none or only a generated file', () => {
    expect(documentHrefOf({ statementId: 's-1' })).toBe('/statements/s-1/edit');
    expect(documentHrefOf({ statementId: 's-1', generatedDocument: false })).toBe('/statements/s-1/edit');
    expect(documentHrefOf({ statementId: 's-1', generatedDocument: true })).toBeNull();
    expect(documentHrefOf({ statementId: null })).toBeNull();
  });
});
