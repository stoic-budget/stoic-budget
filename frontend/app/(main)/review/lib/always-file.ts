import type { ReviewInboxItem, ReviewTransactionItem } from './review-inbox-model';

/** Payees that are a different shop every time: "always file PAYPAL" would be wrong. */
const PAYMENT_PROCESSORS = [
  'paypal',
  'stripe',
  'square',
  'venmo',
  'zelle',
  'cash app',
  'klarna',
  'payoneer',
  'apple pay',
  'google pay',
];

export interface AlwaysFileTarget {
  /** The payee as the bank wrote it: what the rule matches on. */
  counterparty: string;
  direction?: 'income' | 'expense';
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * What "always file this payee under this category" would be about: the rows
 * share one payee and one direction, and the payee is not a payment processor.
 */
export function alwaysFileTarget(rows: ReviewTransactionItem[]): AlwaysFileTarget | null {
  const [first] = rows;
  const counterparty = first?.counterpartyName.trim();
  if (!(first && counterparty)) {
    return null;
  }
  const alike = (row: ReviewTransactionItem) =>
    same(row.counterpartyName, counterparty) && row.transactionType === first.transactionType;
  if (!rows.every(alike)) {
    return null;
  }
  const name = counterparty.toLowerCase();
  if (PAYMENT_PROCESSORS.some(processor => name.includes(processor))) {
    return null;
  }
  const direction =
    first.transactionType === 'income' || first.transactionType === 'expense'
      ? first.transactionType
      : undefined;
  return { counterparty, ...(direction ? { direction } : {}) };
}

/** The other rows still waiting in Review from the same payee, never a confirmed one. */
export function otherOpenRows(
  items: ReviewInboxItem[],
  counterparty: string,
  except: ReadonlySet<string>,
): string[] {
  return items
    .filter(
      item =>
        item.kind === 'transaction' &&
        !except.has(item.id) &&
        same(item.counterpartyName, counterparty),
    )
    .map(item => item.id);
}
