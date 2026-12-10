import type { Repository } from 'typeorm';
import { countedSql } from '../../common/utils/counted-transactions.util';
import { type Transaction, TransactionType } from '../../entities/transaction.entity';
import { loadDayConverter, sumRowsOrNull } from '../exchange-rates/day-converter';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';

interface FlowRow {
  type: TransactionType;
  currency: string | null;
  amount: string | null;
  day: string;
  count: string;
}

/**
 * What came in and went out of the wallets over a window, in `currency`: each row at its own
 * day's rate, as one booked before the workspace changed currency is still in the old one.
 * A side with a row that has no rate is null, and the currency is named.
 */
export async function cryptoFlows(
  transactionRepo: Repository<Transaction>,
  exchangeRates: ExchangeRatesService,
  workspaceId: string,
  currency: string,
  window: { since: Date | string; until: string | null },
): Promise<{ income: number | null; expense: number | null; missingRates: string[] }> {
  const day = "to_char(t.transaction_date, 'YYYY-MM-DD')";
  const query = transactionRepo
    .createQueryBuilder('t')
    .select('t.transaction_type', 'type')
    .addSelect('t.currency', 'currency')
    .addSelect('t.amount', 'amount')
    .addSelect(day, 'day')
    .addSelect('COUNT(*)', 'count')
    .where('t.workspace_id = :workspaceId', { workspaceId })
    .andWhere('t.crypto_wallet_id IS NOT NULL')
    // A swap and a purchase from a bank account are paired moves, not income and
    // not spending; only their fee legs stay, and those are unpaired. A row left
    // out of budgets is no income or spending figure's either.
    .andWhere('t.transfer_pair_id IS NULL AND t.excluded_from_budgets = false')
    .andWhere('t.transaction_date >= :since', { since: window.since })
    .andWhere(countedSql('t'));
  if (window.until) {
    query.andWhere('t.transaction_date < :until', { until: window.until });
  }
  const rows = await query
    .groupBy(`t.transaction_type, t.currency, t.amount, ${day}`)
    .getRawMany<FlowRow>();

  const convert = await loadDayConverter(exchangeRates, currency, rows, workspaceId);
  const totalFor = (type: TransactionType): number | null =>
    sumRowsOrNull(
      convert,
      rows.filter(row => row.type === type),
      currency,
    );
  const income = totalFor(TransactionType.INCOME);
  const expense = totalFor(TransactionType.EXPENSE);
  return { income, expense, missingRates: [...convert.missing] };
}
