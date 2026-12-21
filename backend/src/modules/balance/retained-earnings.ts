import type { Repository } from 'typeorm';
import { onlyCounted } from '../../common/utils/counted-transactions.util';
import type { Transaction } from '../../entities';
import {
  addAmount,
  type CurrencyAmounts,
  normalizeCurrencyCode,
} from '../exchange-rates/currency-converter';

/**
 * Income less spending up to `date`, per currency. A crypto wallet's rows are left out as the cash
 * line leaves them out (`unassignedRowsSql`), so they never sit in equity with no asset beside them.
 */
export async function retainedEarnings(
  transactions: Repository<Transaction>,
  workspaceId: string,
  date: string,
): Promise<CurrencyAmounts> {
  const rows = await onlyCounted(
    transactions
      .createQueryBuilder('transaction')
      .leftJoin('transaction.statement', 'statement')
      .select('transaction.currency', 'currency')
      .addSelect('COALESCE(SUM(transaction.credit), 0)', 'totalCredit')
      .addSelect('COALESCE(SUM(transaction.debit), 0)', 'totalDebit')
      .where('transaction.workspaceId = :workspaceId', { workspaceId }),
    'transaction',
  )
    .andWhere('transaction.transactionDate <= :date', { date })
    .andWhere('(transaction.cryptoWalletId IS NULL OR transaction.walletId IS NOT NULL)')
    // Rows of a statement in the trash are not part of the books.
    .andWhere('(transaction.statementId IS NULL OR statement.deletedAt IS NULL)')
    .groupBy('transaction.currency')
    .getRawMany<{ currency: string; totalCredit: string; totalDebit: string }>();

  const earnings: CurrencyAmounts = new Map();
  for (const row of rows) {
    addAmount(
      earnings,
      normalizeCurrencyCode(row.currency),
      (Number(row.totalCredit) || 0) - (Number(row.totalDebit) || 0),
    );
  }
  return earnings;
}
