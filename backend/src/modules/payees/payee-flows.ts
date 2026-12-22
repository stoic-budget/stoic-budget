import { In, type Repository } from 'typeorm';
import {
  flowAmountSql,
  incomeSideSql,
  netFlowAmountSql,
  onlyFlows,
  spendingSideSql,
} from '../../common/utils/counted-transactions.util';
import {
  PRIVACY_VIEWER_PARAM,
  readablePrivateSql,
} from '../../common/utils/transaction-privacy.util';
import { formatDay } from '../../contracts/money/day';
import type { Category } from '../../entities/category.entity';
import type { Transaction } from '../../entities/transaction.entity';
import { daySql } from '../exchange-rates/day-converter';
import { toDateOnly } from '../wallets/wallet-ledger';

const MONTHS_LISTED = 12;

/** The money of a row, whichever side it is on. */
export const AMOUNT_SQL = flowAmountSql('transaction');

/** The same, a refund counting negative on the spending side. */
export const NET_AMOUNT_SQL = netFlowAmountSql('transaction');

/** The row's side as `income` / `expense`: money back into an expense category is spending. */
export const SIDE_SQL = `(CASE WHEN ${spendingSideSql('transaction')} THEN 'expense' ELSE 'income' END)`;

/** The rows of one side (`direction`): a refund is on the spending side, not income. */
export const onSide = (direction: 'income' | 'expense'): string =>
  direction === 'income' ? incomeSideSql('transaction') : spendingSideSql('transaction');

/** A row's day, the date its amount converts at (each day at its own rate, as Reports). */
export const TX_DAY = daySql('transaction');
/** A `date` column's day: a raw query hands it back as local midnight. */
export { toDateOnly };

/** The twelve `YYYY-MM` months ending with `end`'s, newest first. */
export function monthsTo(end: Date): string[] {
  return Array.from({ length: MONTHS_LISTED }, (_, back) =>
    formatDay(new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - back, 1))).slice(0, 7),
  );
}

export function lastDayOf(month: string): string {
  const [year, index] = month.split('-').map(Number);
  return formatDay(new Date(Date.UTC(year, index, 0)));
}

/**
 * Rows that count, whoever's they are and whether or not they name a payee:
 * counted like every income and spending figure (`onlyFlows`, no transfers
 * between own accounts), as Reports count them.
 */
export function countedFlows(transactionRepository: Repository<Transaction>, workspaceId: string) {
  const query = transactionRepository
    .createQueryBuilder('transaction')
    .where('transaction.workspaceId = :workspaceId', { workspaceId })
    .andWhere('transaction.transferPairId IS NULL');
  return onlyFlows(query, 'transaction');
}

/** `countedFlows` without another member's private rows. */
export function viewerFlows(
  transactionRepository: Repository<Transaction>,
  workspaceId: string,
  viewerMemberId: string | null,
) {
  return countedFlows(transactionRepository, workspaceId).andWhere(
    readablePrivateSql('transaction'),
    { [PRIVACY_VIEWER_PARAM]: viewerMemberId },
  );
}

/** `viewerFlows` of rows with a payee. */
export function payeeFlows(...args: Parameters<typeof viewerFlows>) {
  return viewerFlows(...args).andWhere('transaction.payeeId IS NOT NULL');
}

/** Names of the workspace's categories among `ids`. */
export async function categoryNamesOf(
  categoryRepository: Repository<Category>,
  workspaceId: string,
  ids: string[],
): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) {
    return new Map();
  }
  const categories = await categoryRepository.find({
    where: { id: In(unique), workspaceId },
    select: { id: true, name: true },
  });
  return new Map(categories.map(category => [category.id, category.name]));
}
