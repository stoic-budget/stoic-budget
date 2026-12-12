import type { Repository } from 'typeorm';
import { loadCurrency } from '../../common/utils/workspace-time-zone.util';
import { Statement } from '../../entities/statement.entity';
import type { Transaction } from '../../entities/transaction.entity';
import type { Workspace } from '../../entities/workspace.entity';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { ownCurrency } from '../exchange-rates/own-currency';
import { statementCashKey } from './ledger-accounts.service';
import type { SkipReason } from './ledger-posting.rules';

/** What names a statement's cash account. */
type CashHome = Pick<Statement, 'bankName' | 'accountNumber'>;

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

/** A row (alias) booked to its wallet: on no statement, or on a manual expense or receipt. */
export const walletOwnRowSql = (
  row: string,
): string => `(${row}."statement_id" IS NULL OR NOT EXISTS (
  SELECT 1 FROM "statements" ts WHERE ts."id" = ${row}."statement_id" AND ${bankStatementSql('ts')}))`;

/**
 * The statement whose cash account a row is booked under: its own, unless a
 * rule put the row in another account than its statement's. Such a row is
 * booked where that account's money is: under the account's latest statement,
 * or, with `null`, under the wallet itself when it has none.
 */
export async function cashHomeOf(
  statements: Repository<Statement>,
  tx: Pick<Transaction, 'workspaceId' | 'walletId'>,
  statement: (CashHome & Pick<Statement, 'walletId' | 'parsingDetails'>) | null,
): Promise<CashHome | null> {
  // An expense typed in on an account is that account's money.
  if (tx.walletId && isOwnEntry(statement)) {
    return null;
  }
  if (!(statement?.walletId && tx.walletId) || tx.walletId === statement.walletId) {
    return statement;
  }
  // The account's latest bank statement: its own entries are not one.
  return statements
    .createQueryBuilder('statement')
    .select(['statement.id', 'statement.bankName', 'statement.accountNumber'])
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
export async function interestSkip(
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

/**
 * The statements with a blank currency code read in the workspace currency, which is the one their
 * cash account, opening balance and rows are keyed under. Read lazily: nothing is looked up when
 * every statement carries a code.
 */
async function inOwnCurrency<T extends Pick<Statement, 'currency'>>(
  statements: T[],
  own: () => Promise<string>,
): Promise<T[]> {
  if (!statements.some(statement => !statement.currency?.trim())) return statements;
  const currency = await own();
  return statements.map(s => (s.currency?.trim() ? s : { ...s, currency }));
}

/** `earliestBankStatements` over statements read in the workspace currency (a write: a failed read throws). */
export async function earliestOwn<
  T extends Pick<Statement, 'bankName' | 'accountNumber' | 'currency' | 'parsingDetails'>,
>(
  rates: Pick<ExchangeRatesService, 'workspaceCurrency'>,
  workspaceId: string,
  statements: T[],
): Promise<Map<string, T>> {
  const own = () => ownCurrency(rates, workspaceId, '', true);
  return earliestBankStatements(await inOwnCurrency(statements, own));
}

/** The latest statement with a closing balance per cash account key, blank currency codes read in the workspace currency. */
export async function latestStatementsOwnCurrency<
  T extends Pick<Statement, 'bankName' | 'accountNumber' | 'currency' | 'balanceEnd'>,
>(
  workspaces: Repository<Workspace>,
  workspaceId: string,
  statements: T[],
): Promise<Map<string, T>> {
  const rates = {
    workspaceCurrency: (id: string, hard?: boolean) => loadCurrency(workspaces, id, hard),
  };
  const own = () => ownCurrency(rates, workspaceId);
  const latest = new Map<string, T>();
  for (const statement of await inOwnCurrency(statements, own)) {
    if (statement.balanceEnd === null || statement.balanceEnd === undefined) continue;
    const key = statementCashKey(statement.bankName, statement.accountNumber, statement.currency);
    if (!latest.has(key)) latest.set(key, statement);
  }
  return latest;
}
