import { buildOfxStatement, isOtherProviderRow, ofxFileName } from '../../../../src/modules/bank-sync/bank-sync-ofx.util';
import type { BankSyncAccount } from '../../../../src/modules/bank-sync/bank-sync-provider.interface';
import { parseOfx, sniffStatementFormat } from '../../../../src/modules/parsing/parsers/statement-formats.util';

const account: BankSyncAccount = {
  id: 'ACT-1',
  name: 'Everyday <Checking> & more',
  org: 'Demo Bank',
  currency: 'usd',
  balance: 1234.5,
  balanceDate: new Date('2026-09-30T12:00:00Z'),
  transactions: [],
};

describe('buildOfxStatement', () => {
  it('round-trips through the OFX parser with ids, amounts, names and the balance', () => {
    const text = buildOfxStatement(account, [
      {
        id: 'TRN-1',
        posted: new Date('2026-09-03T10:00:00Z'),
        amount: -42.5,
        description: 'COFFEE CO',
        payee: 'Coffee & Co',
        memo: 'card 1234',
        pending: false,
      },
      {
        id: 'TRN-2',
        posted: new Date('2026-09-25T00:00:00Z'),
        amount: 3000,
        description: 'ACME PAYROLL',
        pending: false,
      },
    ]);

    expect(sniffStatementFormat(text)).toBe('ofx');
    const parsed = parseOfx(text);
    expect(parsed.metadata.accountNumber).toBe('ACT-1');
    expect(parsed.metadata.institution).toBe('Demo Bank');
    expect(parsed.metadata.balanceEnd).toBe(1234.5);
    expect(parsed.transactions).toHaveLength(2);
    expect(parsed.transactions[0]).toMatchObject({
      documentNumber: 'ACT-1:TRN-1',
      counterpartyName: 'Coffee & Co',
      paymentPurpose: 'card 1234',
      debit: 42.5,
      currency: 'usd',
    });
    expect(parsed.transactions[0].transactionDate.toISOString()).toBe('2026-09-03T00:00:00.000Z');
    expect(parsed.transactions[1]).toMatchObject({
      documentNumber: 'ACT-1:TRN-2',
      counterpartyName: 'ACME PAYROLL',
      credit: 3000,
    });
  });

  it("keeps an amount to its currency's minor units: KWD fils, JPY whole yen (#1139)", () => {
    const row = (amount: number) => ({
      id: 'TRN-1',
      posted: new Date('2026-09-03T10:00:00Z'),
      amount,
      description: 'ACME Store',
      pending: false,
    });
    const kwd = buildOfxStatement({ ...account, currency: 'KWD', balance: 100.125 }, [row(-12.345)]);
    expect(kwd).toContain('<TRNAMT>-12.345');
    expect(parseOfx(kwd).transactions[0].debit).toBe(12.345);
    expect(parseOfx(kwd).metadata.balanceEnd).toBe(100.125);

    expect(buildOfxStatement({ ...account, currency: 'EUR' }, [row(-42.5)])).toContain('<TRNAMT>-42.50');
    expect(buildOfxStatement({ ...account, currency: 'JPY', balance: 1500 }, [row(-1500)])).toContain(
      '<TRNAMT>-1500\n',
    );
  });

  it('marks a row the bank still holds as pending, and only that one, through the parser', () => {
    const row = {
      posted: new Date('2026-09-28T00:00:00Z'),
      amount: -15,
      description: 'ACME STORE - WIRELESS BUDS',
    };
    const text = buildOfxStatement(account, [
      { ...row, id: 'TRN-P', pending: true },
      { ...row, id: 'TRN-B', pending: false },
    ]);

    const [pending, booked] = parseOfx(text).transactions;

    expect(pending).toMatchObject({ documentNumber: 'ACT-1:TRN-P', pending: true });
    expect(booked.documentNumber).toBe('ACT-1:TRN-B');
    expect(booked.pending).toBeUndefined();
  });

  it('is still a valid, empty statement without rows', () => {
    const text = buildOfxStatement({ ...account, balance: null }, []);
    const parsed = parseOfx(text);
    expect(parsed.transactions).toEqual([]);
    expect(parsed.metadata.balanceEnd).toBeUndefined();
  });

  it('takes the days the feed asked for as its period when told, quiet days included', () => {
    const text = buildOfxStatement(
      account,
      [{ id: 'TRN-1', posted: new Date('2026-09-20T00:00:00Z'), amount: -1, description: 'Corner Cafe', pending: false }],
      new Date('2026-09-25T09:00:00Z'),
      new Date('2026-09-01T09:00:00Z'),
    );
    const parsed = parseOfx(text);
    expect(parsed.metadata.dateFrom?.toISOString().slice(0, 10)).toBe('2026-09-01');
    expect(parsed.metadata.dateTo?.toISOString().slice(0, 10)).toBe('2026-09-25');
  });

  it('names the file after the institution and account, safely', () => {
    expect(ofxFileName(account, new Date('2026-10-01T00:00:00Z'))).toBe(
      'demo-bank-everyday-checking-more-20261001.ofx',
    );
  });
});

describe('isOtherProviderRow', () => {
  it('is another payment only for two different provider ids of the same account', () => {
    expect(isOtherProviderRow('ACT-1', 'ACT-1:F-2', 'ACT-1:F-1')).toBe(true);
    expect(isOtherProviderRow('ACT-1', 'ACT-1:F-1', 'ACT-1:F-1')).toBe(false);
    expect(isOtherProviderRow('ACT-1', 'ACT-1:F-2', 'ACT-9:F-1')).toBe(false);
    expect(isOtherProviderRow('ACT-1', 'ACT-1:F-2', '000123')).toBe(false);
    expect(isOtherProviderRow('ACT-1', 'ACT-1:F-2', null)).toBe(false);
    expect(isOtherProviderRow('ACT-1', null, 'ACT-1:F-1')).toBe(false);
    expect(isOtherProviderRow(null, ':F-2', ':F-1')).toBe(false);
  });
});
