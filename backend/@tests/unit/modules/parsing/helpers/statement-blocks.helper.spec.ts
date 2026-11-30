import { joinStatementBlocks } from '@/modules/parsing/helpers/statement-blocks.helper';
import type { StatementBlock } from '@/modules/parsing/helpers/statement-blocks.helper';

const ACCOUNT = 'DE89370400440532013000';
const OTHER = 'NL91ABNA0417164300';

const block = (
  accountNumber: string,
  currency: string,
  day: string,
  debit: number,
  balances: { balanceStart?: number; balanceEnd?: number },
): StatementBlock => ({
  metadata: {
    accountNumber,
    currency,
    dateFrom: new Date(`${day}T00:00:00Z`),
    dateTo: new Date(`${day}T00:00:00Z`),
    ...balances,
  },
  transactions: [
    { transactionDate: new Date(`${day}T00:00:00Z`), counterpartyName: 'ACME Store', paymentPurpose: '', debit, currency },
  ],
});

describe('joinStatementBlocks', () => {
  it('returns a single block as it is', () => {
    const only = block(ACCOUNT, 'EUR', '2026-03-02', 100, { balanceStart: 1000, balanceEnd: 900 });
    expect(joinStatementBlocks([only])).toMatchObject(only);
  });

  it('dates a block without a period by its rows, and an empty file by today', () => {
    const { dateFrom: _from, dateTo: _to, ...undated } = block(ACCOUNT, 'EUR', '2026-03-02', 100, {}).metadata;
    const rows = block(ACCOUNT, 'EUR', '2026-03-02', 100, {}).transactions;
    expect(joinStatementBlocks([{ metadata: undated, transactions: rows }]).metadata.dateTo).toEqual(
      new Date('2026-03-02T00:00:00Z'),
    );
    const before = Date.now();
    const empty = joinStatementBlocks([{ metadata: undated, transactions: [] }]);
    expect(empty.metadata.dateTo.getTime()).toBeGreaterThanOrEqual(before);
  });

  it('joins blocks of one account: all rows, first opening, last closing, the whole period', () => {
    const joined = joinStatementBlocks([
      block(ACCOUNT, 'EUR', '2026-03-02', 100, { balanceStart: 1000, balanceEnd: 900 }),
      block(ACCOUNT, 'EUR', '2026-03-03', 250, { balanceStart: 900, balanceEnd: 650 }),
    ]);
    expect(joined.metadata).toMatchObject({
      accountNumber: ACCOUNT,
      balanceStart: 1000,
      balanceEnd: 650,
      dateFrom: new Date('2026-03-02T00:00:00Z'),
      dateTo: new Date('2026-03-03T00:00:00Z'),
    });
    expect(joined.transactions.map(t => t.debit)).toEqual([100, 250]);
    expect(joined.otherAccounts).toBeUndefined();
  });

  it('does not borrow a balance from a later block when the first has none', () => {
    const joined = joinStatementBlocks([
      block(ACCOUNT, 'EUR', '2026-03-02', 100, {}),
      block(ACCOUNT, 'EUR', '2026-03-03', 250, { balanceStart: 900, balanceEnd: 650 }),
    ]);
    expect(joined.metadata.balanceStart).toBeUndefined();
    expect(joined.metadata.balanceEnd).toBe(650);
  });

  it('gives each other account or currency a statement of its own', () => {
    const joined = joinStatementBlocks([
      block(ACCOUNT, 'EUR', '2026-03-02', 100, { balanceEnd: 900 }),
      block(OTHER, 'EUR', '2026-03-02', 20, { balanceEnd: 80 }),
      block(ACCOUNT, 'USD', '2026-03-02', 5, { balanceEnd: 45 }),
      block(ACCOUNT, 'EUR', '2026-03-03', 250, { balanceEnd: 650 }),
    ]);
    expect(joined.metadata).toMatchObject({ accountNumber: ACCOUNT, currency: 'EUR', balanceEnd: 650 });
    expect(joined.transactions).toHaveLength(2);
    expect(joined.otherAccounts?.map(other => [other.metadata.accountNumber, other.metadata.currency])).toEqual([
      [OTHER, 'EUR'],
      [ACCOUNT, 'USD'],
    ]);
    expect(joined.otherAccounts?.[1].transactions[0]).toMatchObject({ debit: 5, currency: 'USD' });
  });

  it('takes the oldest block\'s opening and the newest one\'s closing when the file is newest first', () => {
    const joined = joinStatementBlocks([
      block(ACCOUNT, 'EUR', '2026-03-03', 250, { balanceStart: 900, balanceEnd: 650 }),
      block(ACCOUNT, 'EUR', '2026-03-02', 100, { balanceStart: 1000, balanceEnd: 900 }),
    ]);
    expect(joined.metadata).toMatchObject({ balanceStart: 1000, balanceEnd: 650 });
    expect(joined.transactions.map(t => t.debit)).toEqual([100, 250]);
  });

  it('orders blocks of one day by the bank\'s sequence', () => {
    const joined = joinStatementBlocks([
      { ...block(ACCOUNT, 'EUR', '2026-03-02', 250, { balanceStart: 900, balanceEnd: 650 }), sequence: 2 },
      { ...block(ACCOUNT, 'EUR', '2026-03-02', 100, { balanceStart: 1000, balanceEnd: 900 }), sequence: 1 },
    ]);
    expect(joined.metadata).toMatchObject({ balanceStart: 1000, balanceEnd: 650 });
  });

  it('dates a statement by its dated blocks, not by today, when a block has neither rows nor a period', () => {
    const quiet: StatementBlock = {
      metadata: { accountNumber: ACCOUNT, currency: 'EUR', balanceStart: 900, balanceEnd: 900 },
      transactions: [],
    };
    const joined = joinStatementBlocks([
      block(ACCOUNT, 'EUR', '2026-03-02', 100, { balanceStart: 1000, balanceEnd: 900 }),
      quiet,
    ]);
    expect(joined.metadata.dateTo).toEqual(new Date('2026-03-02T00:00:00Z'));
    expect(joined.metadata.balanceEnd).toBe(900);
  });

  it('keeps an undated block after the block before it', () => {
    const quiet: StatementBlock = {
      metadata: { accountNumber: ACCOUNT, currency: 'EUR', balanceStart: 900, balanceEnd: 900 },
      transactions: [],
    };
    const joined = joinStatementBlocks([
      block(ACCOUNT, 'EUR', '2026-03-02', 100, { balanceStart: 1000, balanceEnd: 900 }),
      quiet,
      block(ACCOUNT, 'EUR', '2026-03-04', 250, { balanceStart: 900, balanceEnd: 650 }),
    ]);
    expect(joined.metadata).toMatchObject({ balanceStart: 1000, balanceEnd: 650 });
  });

  it('makes the first account with rows the statement, not an empty one before it', () => {
    const empty = { ...block(OTHER, 'EUR', '2026-03-02', 0, {}), transactions: [] };
    const joined = joinStatementBlocks([empty, block(ACCOUNT, 'EUR', '2026-03-02', 100, {})]);
    expect(joined.metadata.accountNumber).toBe(ACCOUNT);
    expect(joined.otherAccounts).toBeUndefined();
  });

  it('drops another account that has no rows', () => {
    const empty = { ...block(OTHER, 'EUR', '2026-03-02', 0, {}), transactions: [] };
    const joined = joinStatementBlocks([block(ACCOUNT, 'EUR', '2026-03-02', 100, {}), empty]);
    expect(joined.otherAccounts).toBeUndefined();
  });
});
