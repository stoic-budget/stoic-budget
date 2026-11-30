import type {
  ParsedStatement,
  ParsedStatementMetadata,
} from '../interfaces/parsed-statement.interface';

/**
 * One statement of a file that holds several. Its period is what it prints;
 * without one, its rows give it, and a block with neither has no dates.
 */
export interface StatementBlock extends Pick<ParsedStatement, 'transactions'> {
  metadata: Omit<ParsedStatementMetadata, 'dateFrom' | 'dateTo'> & {
    dateFrom?: Date;
    dateTo?: Date;
  };
  /** Its number in the bank's own sequence (MT940 `:28C:`, camt `ElctrncSeqNb`). */
  sequence?: number;
}

function periodOf(block: StatementBlock): { from?: number; to?: number } {
  const times = block.transactions.map(row => row.transactionDate.getTime());
  return {
    from: block.metadata.dateFrom?.getTime() ?? (times.length ? Math.min(...times) : undefined),
    to: block.metadata.dateTo?.getTime() ?? (times.length ? Math.max(...times) : undefined),
  };
}

/**
 * The blocks of one account oldest first, whatever order the file has: by
 * period start, then end, then by the bank's sequence, then by place in the
 * file. A block without dates stays right after the block before it.
 */
function inPeriodOrder(blocks: StatementBlock[]): StatementBlock[] {
  const keyed = blocks.map((block, index) => ({ block, index, ...periodOf(block) }));
  let previous = keyed.find(item => item.from !== undefined)?.from ?? 0;
  for (const item of keyed) {
    item.from ??= previous;
    item.to ??= item.from;
    previous = item.from;
  }
  return keyed
    .sort((a, b) => {
      const [x, y] = [a.block.sequence, b.block.sequence];
      const bySequence = x !== undefined && y !== undefined ? x - y : 0;
      return (
        (a.from ?? 0) - (b.from ?? 0) ||
        (a.to ?? 0) - (b.to ?? 0) ||
        bySequence ||
        a.index - b.index
      );
    })
    .map(item => item.block);
}

/** Blocks of one account and currency read as one statement. */
function joinAccount(blocks: StatementBlock[]): ParsedStatement {
  const ordered = inPeriodOrder(blocks);
  const first = ordered[0].metadata;
  const last = ordered[ordered.length - 1].metadata;
  const periods = ordered.map(periodOf);
  const froms = periods.flatMap(period => (period.from === undefined ? [] : [period.from]));
  const tos = periods.flatMap(period => (period.to === undefined ? [] : [period.to]));
  return {
    metadata: {
      ...first,
      institution: ordered.find(block => block.metadata.institution)?.metadata.institution,
      dateFrom: new Date(froms.length ? Math.min(...froms) : Date.now()),
      dateTo: new Date(tos.length ? Math.max(...tos) : Date.now()),
      // The opening of a later block and the closing of an earlier one leave rows out.
      balanceStart: first.balanceStart,
      balanceEnd: last.balanceEnd,
    },
    transactions: ordered.flatMap(block => block.transactions),
  };
}

/**
 * Reads the statements a file holds (camt `Stmt`/`Rpt`/`Ntfctn`, OFX
 * `STMTRS`, MT940 messages). The blocks of one account and currency are one
 * statement: every row, the period they span, the oldest block's opening
 * balance and the newest one's closing. Each account with rows is a statement
 * of its own: the first is the result, the rest its `otherAccounts`, as with
 * a QIF or PDF that prints several.
 */
export function joinStatementBlocks(blocks: StatementBlock[]): ParsedStatement {
  const accounts = new Map<string, StatementBlock[]>();
  for (const block of blocks) {
    const key = `${block.metadata.accountNumber}\u0000${block.metadata.currency}`;
    accounts.set(key, [...(accounts.get(key) ?? []), block]);
  }
  const joined = [...accounts.values()].map(joinAccount);
  const withRows = joined.filter(account => account.transactions.length > 0);
  const [first, ...others] = withRows.length ? withRows : joined;
  return others.length ? { ...first, otherAccounts: others } : first;
}
