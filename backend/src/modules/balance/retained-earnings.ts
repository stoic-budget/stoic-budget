import { onlyCounted } from '../../common/utils/counted-transactions.util';
import {
  addAmount,
  type CurrencyAmounts,
  normalizeCurrencyCode,
} from '../exchange-rates/currency-converter';
import { ownCurrency } from '../exchange-rates/own-currency';
import type { CashSources } from './balance-wallet-series';

/** Income less spending up to `date`, per currency. */
export async function retainedEarnings(
  { transactions, exchangeRates }: CashSources,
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
    // Rows of a statement in the trash are not part of the books.
    .andWhere('(transaction.statementId IS NULL OR statement.deletedAt IS NULL)')
    .groupBy('transaction.currency')
    .getRawMany<{ currency: string; totalCredit: string; totalDebit: string }>();

  const blank = await ownCurrency(exchangeRates, workspaceId);
  const earnings: CurrencyAmounts = new Map();
  for (const row of rows) {
    addAmount(
      earnings,
      normalizeCurrencyCode(row.currency) || blank,
      (Number(row.totalCredit) || 0) - (Number(row.totalDebit) || 0),
    );
  }
  return earnings;
}
