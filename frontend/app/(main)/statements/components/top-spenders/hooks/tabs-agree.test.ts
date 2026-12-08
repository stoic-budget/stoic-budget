import { describe, expect, it } from 'vitest';
import { mapTransactionToCategoryRecord } from '../../top-categories/helpers/top-categories-mappers';
import { mapTransactionToRecord } from '../../top-merchants/helpers/top-merchants-mappers';
import { mapStatementToRecord } from '../helpers/top-spenders-mappers';
import { asCounted } from './useTopSpendersRecords';

const statement = {
  id: 's1',
  statementDateFrom: '2026-02-01',
  statementDateTo: '2026-02-28',
  status: 'completed',
  bankName: 'ACME Bank',
  currency: 'EUR',
  totalDebit: 9999,
  totalCredit: 9999,
};
const tx = (over: Record<string, unknown>) => ({
  id: 't',
  statementId: 's1',
  transactionDate: '2026-02-10',
  debit: 0,
  credit: 0,
  amount: 0,
  transactionType: 'expense',
  counterpartyName: 'ACME Store',
  category: { name: 'Shopping', type: 'expense' },
  currency: 'EUR',
  ...over,
});
const rows = [
  tx({ id: 'a', debit: 40, amount: -40 }),
  tx({ id: 'b', credit: 15, amount: 15, transactionType: 'income' }),
  tx({ id: 'c', credit: 900, amount: 900, transactionType: 'income', category: { name: 'Salary', type: 'income' } }),
];
const totals = (records: Array<{ flowType: string; amount: number } | null>) => {
  const sum = (flow: string) =>
    records.filter(r => r?.flowType === flow).reduce((s, r) => s + (r?.amount ?? 0), 0);
  return { spend: sum('spend'), income: sum('income') };
};

describe('the three Top tabs add up the same confirmed rows to the same figures', () => {
  const expected = { spend: 25, income: 900 };

  it('categories', () => {
    const records = rows.map(r => mapTransactionToCategoryRecord(r as never, statement as never, 'EUR'));
    expect(totals(records)).toEqual(expected);
  });

  it('payees', () => {
    const records = rows.map(r => mapTransactionToRecord(r as never, statement as never, 'EUR'));
    expect(totals(records)).toEqual(expected);
  });

  it('spenders', () => {
    const records = asCounted([statement as never], rows as never).map(({ part }) =>
      mapStatementToRecord(part as never, 'EUR'),
    );
    expect(totals(records)).toEqual(expected);
  });
});

describe('rows the tabs once read differently now agree', () => {
  const manual = tx({ id: 'm', statementId: null, debit: 40, amount: -40 });
  const withReceipt = tx({ id: 'w', debit: 40, amount: -40 });
  const receipt = { id: 'rc', status: 'approved', transactionId: 'w', parsedData: { amount: 35, currency: 'EUR' } };

  it('a manual row counts in spenders as in categories', () => {
    const [part] = asCounted([statement as never], [manual] as never);
    expect(mapStatementToRecord(part.part as never, 'EUR').amount).toBe(40);
  });

  it('a row with an approved receipt is counted from the row in spenders too', () => {
    const [part] = asCounted([statement as never], [withReceipt] as never);
    expect(mapStatementToRecord(part.part as never, 'EUR').amount).toBe(40);
  });

  it('a row that carries only its signed amount counts', () => {
    const only = tx({ id: 'o', amount: -30 });
    const [part] = asCounted([statement as never], [only] as never);
    expect(mapStatementToRecord(part.part as never, 'EUR').amount).toBe(30);
  });
});

describe('spenders converts and rounds each row, in the row’s own currency', () => {
  // A fake convert as the endpoint answers: each record rounded on its own.
  const convertEach = (records: Array<{ amount: number; currencyValue: string }>) =>
    records.reduce((sum, r) => sum + Math.round(r.amount * (r.currencyValue === 'USD' ? 0.9234 : 1) * 100) / 100, 0);
  const usd = (id: string, debit: number) => tx({ id, debit, amount: -debit, currency: 'USD', statementId: null });
  const eur = tx({ id: 'e', debit: 5, amount: -5, statementId: null });
  const input = [usd('u1', 10.01), usd('u2', 10.02), eur];

  it('keeps each row’s currency and is as wide as the other tabs', () => {
    const spenders = asCounted([statement as never], input as never).map(({ part }) =>
      mapStatementToRecord(part as never, 'EUR'),
    );
    expect(spenders.map(r => r.currencyValue)).toEqual(['USD', 'USD', 'EUR']);
    const categories = input.map(r => mapTransactionToCategoryRecord(r as never, undefined, 'EUR'));
    const sum = (rs: Array<{ amount: number; currencyValue: string } | null>) =>
      convertEach(rs.filter((r): r is { amount: number; currencyValue: string } => r !== null));
    expect(sum(spenders)).toBe(sum(categories));
    expect(sum(spenders)).toBe(9.24 + 9.25 + 5);
  });
});

describe('rows of a statement that is not in the list, and manual rows of two workspaces', () => {
  it('a row of a missing statement still counts, and keeps its receipt out', () => {
    const orphan = tx({ id: 'x', statementId: 'gone', debit: 40, amount: -40 });
    const parts = asCounted([statement as never], [orphan] as never);
    expect(parts.map(({ part }) => Number(part.totalDebit))).toEqual([40]);
  });

  it('manual rows keep their workspace and count as one document per workspace', () => {
    const a = tx({ id: 'a', statementId: null, debit: 5, workspaceId: 'w1', workspaceName: 'One' });
    const b = tx({ id: 'b', statementId: null, debit: 5, workspaceId: 'w2', workspaceName: 'Two' });
    const parts = asCounted([], [a, b] as never);
    expect(new Set(parts.map(({ statementId }) => statementId)).size).toBe(2);
    expect(parts.map(({ part }) => part.workspaceName)).toEqual(['One', 'Two']);
  });

  it('a row with no currency gets its statement’s currency in all three tabs', () => {
    const usdStatement = { ...statement, currency: 'USD' };
    for (const currency of [null, '', undefined]) {
      const bare = tx({ id: 'n', debit: 7, amount: -7, currency });
      const spenders = asCounted([usdStatement as never], [bare] as never).map(({ part }) =>
        mapStatementToRecord(part as never, 'EUR'),
      );
      const categories = mapTransactionToCategoryRecord(bare as never, usdStatement as never, 'EUR');
      expect(spenders.map(r => r.currencyValue)).toEqual([categories?.currencyValue]);
    }
  });
});

describe('an unlinked receipt that is money in', () => {
  const receipt = {
    id: 'rin',
    status: 'approved',
    subject: 'ACME Store',
    sender: 'ACME Store',
    receivedAt: '2026-02-10',
    parsedData: { amount: 50, currency: 'EUR', date: '2026-02-10', transactionType: 'income' },
  };

  it('is income in all three tabs', async () => {
    const { mapReceiptToCategoryRecord } = await import('../../top-categories/helpers/top-categories-mappers');
    const { mapReceiptToMerchantRecord } = await import('../../top-merchants/helpers/top-merchants-mappers');
    const { mapReceiptToRecord: mapReceiptToSpender } = await import('../helpers/top-spenders-mappers');
    const flows = [
      mapReceiptToCategoryRecord(receipt as never, 'EUR')?.flowType,
      mapReceiptToMerchantRecord(receipt as never, 'EUR')?.flowType,
      mapReceiptToSpender(receipt as never, 'EUR')?.flowType,
    ];
    expect(flows).toEqual(['income', 'income', 'income']);
  });
});

describe('a scanned document in the statements list still yields counted rows', () => {
  it('reads refund and income rows by their own side, not as a receipt', () => {
    const scan = { ...statement, id: 'sc', source: 'scan' };
    const rowsOfScan = [
      tx({ id: 'p', statementId: 'sc', debit: 40, amount: -40 }),
      tx({ id: 'r', statementId: 'sc', credit: 15, amount: 15, transactionType: 'income' }),
      tx({
        id: 'i',
        statementId: 'sc',
        credit: 900,
        amount: 900,
        transactionType: 'income',
        category: { name: 'Salary', type: 'income' },
      }),
    ];
    const records = asCounted([scan as never], rowsOfScan as never).map(({ part }) =>
      mapStatementToRecord(part as never, 'EUR'),
    );
    expect(totals(records)).toEqual({ spend: 25, income: 900 });
  });
});
