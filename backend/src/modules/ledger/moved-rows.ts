import type { EntityManager, Repository } from 'typeorm';
import { countedSql, mirroredLegCountsSql } from '../../common/utils/counted-transactions.util';
import { Statement } from '../../entities/statement.entity';
import { type Transaction, TransferPairSource } from '../../entities/transaction.entity';
import { statementCashKey } from './ledger-accounts.service';
import type { SkipReason } from './ledger-posting.rules';

/** What names a statement's cash account. */
type CashHome = Pick<Statement, 'walletId' | 'bankName' | 'accountNumber'>;

/**
 * A manual expense, a receipt scan and a bank's text message are stored as
 * statements too, but they are entries of the account they name, not a bank's
 * statement of it.
 */
const OWN_ENTRY_DETECTORS = ['manual-expense', 'receipt-scan', 'sms'];

export function isOwnEntry(statement: Pick<Statement, 'parsingDetails'> | null): boolean {
  return OWN_ENTRY_DETECTORS.includes(String(statement?.parsingDetails?.detectedBy ?? ''));
}

/** The same in SQL, for a statements alias: true for a bank's statement. */
export const bankStatementSql = (alias: string): string =>
  `coalesce(${alias}."parsing_details"->>'detectedBy', '') NOT IN (${OWN_ENTRY_DETECTORS.map(d => `'${d}'`).join(', ')})`;

/** A wallet (alias) with no rows of a bank statement: its opening balance is its own to book. */
export const noBankStatementRowsSql = (wallet: string): string => `NOT EXISTS (
  SELECT 1 FROM "transactions" st JOIN "statements" ss ON ss."id" = st."statement_id"
   WHERE st."wallet_id" = ${wallet}."id" AND ${bankStatementSql('ss')})`;

/**
 * A row (alias) booked to its wallet: on no statement, or on a manual expense or
 * receipt of a wallet with no bank statement attached (`cashHomeOf`).
 */
export const walletOwnRowSql = (
  row: string,
): string => `(${row}."statement_id" IS NULL OR (NOT EXISTS (
  SELECT 1 FROM "statements" ts WHERE ts."id" = ${row}."statement_id" AND ${bankStatementSql('ts')})
  AND NOT EXISTS (
  SELECT 1 FROM "statements" bs WHERE bs."wallet_id" = ${row}."wallet_id"
     AND bs."deleted_at" IS NULL AND ${bankStatementSql('bs')})))`;

/**
 * The statement whose cash account a row is booked under: its own, unless a
 * rule put the row in another account than its statement's, or it was typed in
 * on the account (a manual expense, a receipt). Such a row is booked where that
 * account's money is: under the account's latest bank statement, or, with
 * `null`, under the wallet itself when it has none.
 */
export async function cashHomeOf(
  statements: Repository<Statement>,
  tx: Pick<Transaction, 'workspaceId' | 'walletId'>,
  statement: (CashHome & Pick<Statement, 'parsingDetails'>) | null,
): Promise<CashHome | null> {
  // An expense typed in on an account is that account's money: with its bank
  // statement rows when it has them, not in a second cash account beside them.
  const ownEntry = Boolean(tx.walletId) && isOwnEntry(statement);
  if (!ownEntry && (!(statement?.walletId && tx.walletId) || tx.walletId === statement.walletId)) {
    return statement;
  }
  // The account's latest bank statement: its own entries are not one.
  return statements
    .createQueryBuilder('statement')
    .select(['statement.id', 'statement.walletId', 'statement.bankName', 'statement.accountNumber'])
    .where('statement.workspaceId = :workspaceId', { workspaceId: tx.workspaceId })
    .andWhere('statement.walletId = :walletId', { walletId: tx.walletId })
    .andWhere('statement.deletedAt IS NULL')
    .andWhere(bankStatementSql('statement'))
    .orderBy('statement.statementDateTo', 'DESC', 'NULLS FIRST')
    .addOrderBy('statement.createdAt', 'DESC')
    .getOne();
}

/**
 * Whether the wallet mirrors a bank account whose statements already carry its
 * opening balance: a bank statement is attached to it, or it holds rows of one
 * (a manual expense or a receipt on it does not count).
 * A row a rule moved in from another account's statement does not make it one:
 * a cash wallet that took such a row keeps its own opening.
 */
export async function mirrorsAStatement(
  transactions: Repository<Transaction>,
  workspaceId: string,
  walletId: string,
): Promise<boolean> {
  const attached = await transactions.manager
    .getRepository(Statement)
    .createQueryBuilder('statement')
    .where('statement.workspaceId = :workspaceId', { workspaceId })
    .andWhere('statement.walletId = :walletId', { walletId })
    .andWhere(bankStatementSql('statement'))
    .getExists();
  if (attached) {
    return true;
  }
  return transactions
    .createQueryBuilder('transaction')
    .innerJoin(Statement, 'statement', 'statement.id = transaction.statementId')
    .where('transaction.workspaceId = :workspaceId', { workspaceId })
    .andWhere('transaction.walletId = :walletId', { walletId })
    .andWhere('(statement.walletId IS NULL OR statement.walletId = transaction.walletId)')
    .andWhere(bankStatementSql('statement'))
    .getExists();
}

/**
 * Why interest split off a loan payment (loans/loan-interest-row) is not
 * booked: it has no statement of its own and counts only while its payment
 * does (`countedSql`), so a payment in Review, flagged a duplicate or on a
 * statement in the trash keeps its interest out of the ledger too. Null for
 * every other row, and for interest whose payment counts.
 */
async function interestSkip(
  transactions: Repository<Transaction>,
  tx: Pick<Transaction, 'workspaceId' | 'loanInterestOfId'>,
): Promise<SkipReason | 'statement_deleted' | null> {
  if (!tx.loanInterestOfId) {
    return null;
  }
  const [payment]: Array<{ is_duplicate: boolean; is_verified: boolean; trashed: boolean }> =
    await transactions.query(
      `SELECT p."is_duplicate", p."is_verified", (s."deleted_at" IS NOT NULL) AS "trashed"
         FROM "transactions" p LEFT JOIN "statements" s ON s."id" = p."statement_id"
        WHERE p."id" = $1 AND p."workspace_id" = $2`,
      [tx.loanInterestOfId, tx.workspaceId],
    );
  if (!payment) {
    return null;
  }
  if (payment.is_duplicate) {
    return 'duplicate';
  }
  if (!payment.is_verified) {
    return 'unconfirmed';
  }
  return payment.trashed ? 'statement_deleted' : null;
}

/**
 * Why a row that goes with another one is not booked: interest with its payment
 * (`interestSkip`), and the mirror "transfer to account" booked with the leg it
 * mirrors. That leg counts nowhere once its statement is in the trash, unless a
 * copy stands in for it (`mirroredLegCountsSql`, the rule balances follow).
 */
export async function linkedRowSkip(
  transactions: Repository<Transaction>,
  tx: Pick<Transaction, 'id' | 'workspaceId' | 'loanInterestOfId' | 'transferPairSource'>,
): Promise<SkipReason | 'statement_deleted' | null> {
  if (tx.transferPairSource !== TransferPairSource.MIRROR) {
    return interestSkip(transactions, tx);
  }
  const [mirror]: Array<{ counts: boolean }> = await transactions.query(
    `SELECT ${mirroredLegCountsSql('t')} AS "counts" FROM "transactions" t
      WHERE t."id" = $1 AND t."workspace_id" = $2`,
    [tx.id, tx.workspaceId],
  );
  return mirror && !mirror.counts ? 'statement_deleted' : null;
}

/**
 * Queues the mirrors whose books no longer say what the balances do. Trashing
 * or restoring a leg's statement changes other rows only (the leg, a copy
 * standing in for it), so nothing marks the mirror itself; those rows are dirty
 * and bring the sync here.
 */
export async function queueStaleMirrors(
  manager: Pick<EntityManager, 'query'>,
  workspaceId: string,
): Promise<void> {
  await manager.query(
    `UPDATE "transactions" t
        SET "ledger_dirty" = true, "ledger_error" = NULL, "ledger_attempted_at" = NULL
      WHERE t."workspace_id" = $1 AND t."transfer_pair_source" = $2 AND NOT t."ledger_dirty"
        AND ${countedSql('t')} <> EXISTS (
          SELECT 1 FROM "journal_entries" e
           WHERE e."source_transaction_id" = t."id" AND e."workspace_id" = t."workspace_id"
             AND e."source" = 'transaction' AND e."status" = 'posted' AND e."reversal_of_id" IS NULL)`,
    [workspaceId, TransferPairSource.MIRROR],
  );
}

/**
 * The earliest bank statement of each statement cash account, the one whose
 * opening balance is booked. Statements come sorted by date (undated last in
 * Postgres), so the first seen per key is the earliest. A manual expense or a
 * receipt is no bank's statement and carries no opening.
 */
export function earliestBankStatements<
  T extends Pick<Statement, 'bankName' | 'accountNumber' | 'currency' | 'parsingDetails'>,
>(statements: T[]): Map<string, T> {
  const earliest = new Map<string, T>();
  for (const statement of statements) {
    if (isOwnEntry(statement)) continue;
    const key = statementCashKey(statement.bankName, statement.accountNumber, statement.currency);
    if (!earliest.has(key)) earliest.set(key, statement);
  }
  return earliest;
}
