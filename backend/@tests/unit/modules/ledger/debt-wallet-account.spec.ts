import { describe, expect, it } from 'vitest';
import { LedgerAccountType, NormalBalance } from '../../../../src/entities/ledger-account.entity';
import { cashAccountRow } from '../../../../src/modules/ledger/ledger-cash-account-row';
import {
  LEDGER_ACCOUNT_CODES,
  walletParentCode,
} from '../../../../src/modules/ledger/ledger-default-accounts';

const rowUnder = (parentCode: string) =>
  cashAccountRow('w1', 'p1', 'CASH_W_AAAA1111', 'ACME Card · EUR', 'eur', { walletId: 'wallet-1' }, parentCode);

describe('where a wallet opens its ledger account (#1376)', () => {
  it('opens a card and a loan under Liabilities', () => {
    expect(walletParentCode('credit_card')).toBe(LEDGER_ACCOUNT_CODES.LIABILITIES);
    expect(walletParentCode('loan')).toBe(LEDGER_ACCOUNT_CODES.LIABILITIES);
  });

  it('keeps every other wallet, and one of unknown type, under Cash', () => {
    for (const type of ['checking', 'cash', 'savings', 'deposit', 'brokerage'] as const) {
      expect(walletParentCode(type)).toBe(LEDGER_ACCOUNT_CODES.CASH);
    }
    expect(walletParentCode(undefined)).toBe(LEDGER_ACCOUNT_CODES.CASH);
  });

  it('makes the account owed, with a credit balance, under Liabilities', () => {
    const row = rowUnder(LEDGER_ACCOUNT_CODES.LIABILITIES);
    expect(row.accountType).toBe(LedgerAccountType.LIABILITY);
    expect(row.normalBalance).toBe(NormalBalance.CREDIT);
    expect(row.currency).toBe('EUR');
  });

  it('makes the account held, with a debit balance, under Cash', () => {
    const row = rowUnder(LEDGER_ACCOUNT_CODES.CASH);
    expect(row.accountType).toBe(LedgerAccountType.ASSET);
    expect(row.normalBalance).toBe(NormalBalance.DEBIT);
  });
});
