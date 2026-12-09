import type { EntityManager } from 'typeorm';
import { formatDay } from '../../../contracts/money/day';
import type { Transaction } from '../../../entities/transaction.entity';
import { bankStatementSql } from '../../ledger/moved-rows';

/**
 * A bank's text message and the bank's own row for the same payment, a
 * statement row or a synced one, whichever arrives first: the bank's row is
 * the original, the message's row its copy. The bank's row is what balances
 * and statement checks hold against, and trashing the message's document then
 * never hides money that counts.
 *
 * Same money: same currency, same side and amount to the cent, at most three
 * days apart (a card payment posts a few days later), on the same account
 * when both name one. Each row pairs with one other, the closest date first.
 */

/** `duplicateMatchType` of a message's row that repeats a bank row. */
export const SMS_COPY = 'sms';
const DAYS_APART = 3;
const DAY_MS = 86_400_000;

type Money = Pick<Transaction, 'transactionDate' | 'currency' | 'debit' | 'credit' | 'walletId'>;

function sideOf(row: Pick<Transaction, 'debit' | 'credit'>) {
  const debit = Number(row.debit ?? 0);
  const credit = Number(row.credit ?? 0);
  if (debit > 0) return { debit: true, cents: Math.round(debit * 100) };
  if (credit > 0) return { debit: false, cents: Math.round(credit * 100) };
  return null;
}

const dayOf = (value: Date | string) => formatDay(new Date(value));
const daysApart = (a: Date | string, b: Date | string) =>
  Math.abs(Date.parse(dayOf(a)) - Date.parse(dayOf(b))) / DAY_MS;

function sameMoney(a: Money, b: Money): boolean {
  const [sideA, sideB] = [sideOf(a), sideOf(b)];
  return (
    sideA !== null &&
    sideA.debit === sideB?.debit &&
    sideA.cents === sideB.cents &&
    a.currency === b.currency &&
    daysApart(a.transactionDate, b.transactionDate) <= DAYS_APART &&
    (!(a.walletId && b.walletId) || a.walletId === b.walletId)
  );
}

/** Rows of one side that are not copies and have no copy yet, around these days. */
async function openRows(
  manager: EntityManager,
  workspaceId: string,
  of: 'bank' | 'sms',
  days: string[],
  currencies: string[],
): Promise<Array<Money & { id: string }>> {
  const statements =
    of === 'bank' ? bankStatementSql('s') : `s.parsing_details->>'detectedBy' = '${SMS_COPY}'`;
  const sorted = [...days].sort();
  return manager.query(
    `SELECT t.id, t.transaction_date AS "transactionDate", t.currency, t.debit, t.credit,
            t.wallet_id AS "walletId"
       FROM transactions t
       JOIN statements s ON s.id = t.statement_id AND s.workspace_id = t.workspace_id
      WHERE t.workspace_id = $1 AND s.deleted_at IS NULL AND ${statements}
        AND t.is_duplicate = false AND t.crypto_wallet_id IS NULL
        AND t.currency = ANY($2::text[])
        AND t.transaction_date BETWEEN $3::date - $5::int AND $4::date + $5::int
        AND NOT EXISTS (
          SELECT 1 FROM transactions c
           WHERE c.workspace_id = t.workspace_id AND c.duplicate_of_id = t.id AND c.is_duplicate = true)`,
    [workspaceId, currencies, sorted[0], sorted[sorted.length - 1], DAYS_APART],
  );
}

function closest<T extends Money & { id: string }>(row: Money, pool: T[], taken: Set<string>) {
  return pool
    .filter(candidate => !taken.has(candidate.id) && sameMoney(row, candidate))
    .sort(
      (a, b) =>
        daysApart(a.transactionDate, row.transactionDate) -
          daysApart(b.transactionDate, row.transactionDate) || a.id.localeCompare(b.id),
    )[0];
}

/** The bank's row a new message's row repeats, when the bank's row came first. */
export async function bankRowFor(
  manager: EntityManager,
  workspaceId: string,
  row: Money,
): Promise<string | null> {
  if (!sideOf(row)) return null;
  const pool = await openRows(
    manager,
    workspaceId,
    'bank',
    [dayOf(row.transactionDate)],
    [row.currency],
  );
  return closest(row, pool, new Set())?.id ?? null;
}

/**
 * Bank rows just saved: the messages' rows that announced them become their
 * copies. Answers how many did.
 */
export async function settleSmsCopies(
  manager: EntityManager,
  workspaceId: string,
  saved: Array<Money & Pick<Transaction, 'id' | 'isDuplicate'>>,
): Promise<number> {
  const bankRows = saved.filter(row => row.id && !row.isDuplicate && sideOf(row));
  if (bankRows.length === 0) return 0;
  const pool = await openRows(
    manager,
    workspaceId,
    'sms',
    bankRows.map(row => dayOf(row.transactionDate)),
    [...new Set(bankRows.map(row => row.currency))],
  );
  const taken = new Set<string>();
  for (const bankRow of bankRows) {
    const copy = closest(bankRow, pool, taken);
    if (!copy) continue;
    taken.add(copy.id);
    await manager.query(
      `UPDATE transactions SET is_duplicate = true, duplicate_of_id = $3, duplicate_match_type = $4
        WHERE workspace_id = $1 AND id = $2 AND is_duplicate = false`,
      [workspaceId, copy.id, bankRow.id, SMS_COPY],
    );
  }
  return taken.size;
}
