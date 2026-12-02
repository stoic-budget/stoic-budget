import type { Transaction } from '../../../../src/entities/transaction.entity';
import { documentOf, withDocument } from '../../../../src/modules/review-inbox/review-document';

const rowOf = (statement: Record<string, unknown> | null) =>
  ({ ownerMemberId: null, isPrivate: false, statement }) as unknown as Transaction;

const statement = {
  id: 'stmt-1',
  fileName: 'example-bank-2026-01.csv',
  fileType: 'csv',
  currency: 'USD',
  wallet: { id: 'wallet-eur', currency: 'EUR' },
};

describe("a Review row's document (#675)", () => {
  it('names both currencies when the statement is not in its account’s', () => {
    expect(documentOf(rowOf(statement), null, null)).toEqual({
      source: 'statement',
      id: 'stmt-1',
      fileName: 'example-bank-2026-01.csv',
      fileType: 'csv',
      currencyMismatch: { statementCurrency: 'USD', accountCurrency: 'EUR' },
    });
  });

  it('says nothing of currency for a statement in its account’s, or of no account', () => {
    const plain = { source: 'statement', id: 'stmt-1', fileName: statement.fileName, fileType: 'csv' };
    expect(documentOf(rowOf({ ...statement, currency: 'eur' }), null, null)).toEqual(plain);
    expect(documentOf(rowOf({ ...statement, wallet: null }), null, null)).toEqual(plain);
  });

  it("reads the statement's currency and its account's, in the workspace", () => {
    const selected: string[] = [];
    const joins: string[][] = [];
    const query = {
      addSelect: (columns: string[]) => {
        selected.push(...columns);
        return query;
      },
      leftJoin: (...args: string[]) => {
        joins.push(args);
        return query;
      },
    };
    withDocument(query as never);
    expect(selected).toEqual(
      expect.arrayContaining(['s.id', 's.fileName', 's.fileType', 's.currency', 'sw.id', 'sw.currency']),
    );
    expect(joins).toEqual([['s.wallet', 'sw', 'sw.workspaceId = s.workspaceId']]);
  });
});
