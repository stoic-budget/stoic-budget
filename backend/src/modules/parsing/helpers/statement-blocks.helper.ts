import type { ParsedStatement } from '../interfaces/parsed-statement.interface';

type Block = Pick<ParsedStatement, 'metadata' | 'transactions'>;

/** Blocks of one account and currency, in file order, read as one statement. */
function joinAccount(blocks: Block[]): Block {
  if (blocks.length === 1) return blocks[0];
  const first = blocks[0].metadata;
  const last = blocks[blocks.length - 1].metadata;
  return {
    metadata: {
      ...first,
      institution: blocks.find(block => block.metadata.institution)?.metadata.institution,
      dateFrom: new Date(Math.min(...blocks.map(block => block.metadata.dateFrom.getTime()))),
      dateTo: new Date(Math.max(...blocks.map(block => block.metadata.dateTo.getTime()))),
      // The opening of a later block and the closing of an earlier one leave rows out.
      balanceStart: first.balanceStart,
      balanceEnd: last.balanceEnd,
    },
    transactions: blocks.flatMap(block => block.transactions),
  };
}

/**
 * Reads the statements a file holds one after another (camt `Stmt`/`Rpt`/
 * `Ntfctn`, OFX `STMTRS`, MT940 messages). The blocks of one account and
 * currency are one statement: every row, the period they span, the first
 * block's opening balance and the last one's closing. Each other account with
 * rows is a statement of its own: the first account is the result, the rest
 * its `otherAccounts`, as with a QIF or PDF that prints several.
 */
export function joinStatementBlocks(blocks: Block[]): ParsedStatement {
  if (blocks.length === 1) return blocks[0];
  const accounts = new Map<string, Block[]>();
  for (const block of blocks) {
    const key = `${block.metadata.accountNumber}\u0000${block.metadata.currency}`;
    accounts.set(key, [...(accounts.get(key) ?? []), block]);
  }
  const joined = [...accounts.values()].map(joinAccount);
  const [first, ...others] = [
    joined[0],
    ...joined.slice(1).filter(account => account.transactions.length > 0),
  ];
  return others.length ? { ...first, otherAccounts: others } : first;
}
