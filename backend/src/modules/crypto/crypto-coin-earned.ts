import type { Repository } from 'typeorm';
import { addDays, formatDay } from '../../common/recurrence/date-only';
import { onlyCounted } from '../../common/utils/counted-transactions.util';
import type { CryptoCoinDetail } from '../../contracts';
import type { CryptoWallet } from '../../entities/crypto-wallet.entity';
import { type Transaction, TransactionType } from '../../entities/transaction.entity';
import { loadDayConverter, sumRowsOrNull } from '../exchange-rates/day-converter';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import type { ExchangeName } from './crypto-exchange-csv';
import { FREE_HISTORY_DAYS } from './crypto-price.service';
import { isReward } from './crypto-rewards';
import { addDecimals } from './crypto-transfer.mapper';

/**
 * What a coin earned over the chart's year. A stored reward is worth what it was booked at,
 * the price of its day; one still waiting for a coin, a price or a rate adds its coins and
 * leaves the money unknown.
 */
export async function coinEarned(
  deps: { transactions: Repository<Transaction>; exchangeRates: ExchangeRatesService },
  wallets: Array<Pick<CryptoWallet, 'label' | 'awaitingCoin' | 'awaitingRate'>>,
  { workspaceId, asset, currency }: { workspaceId: string; asset: string; currency: string },
): Promise<CryptoCoinDetail['earned']> {
  const from = addDays(formatDay(new Date()), -FREE_HISTORY_DAYS);
  const rows = await onlyCounted(
    deps.transactions
      .createQueryBuilder('t')
      .where('t.workspaceId = :workspaceId', { workspaceId })
      .andWhere('t.cryptoAsset = :asset', { asset })
      .andWhere('t.cryptoReward = true'),
    't',
  )
    .andWhere('t.transactionType = :income', { income: TransactionType.INCOME })
    .andWhere('t.transactionDate >= :from', { from: `${from}T00:00:00.000Z` })
    .getMany();
  const waiting = wallets.flatMap(wallet =>
    [...(wallet.awaitingCoin ?? []), ...(wallet.awaitingRate ?? [])].flatMap(({ entry }) =>
      entry &&
      entry.asset === asset &&
      entry.date >= from &&
      isReward(wallet.label as ExchangeName, entry)
        ? [String(entry.amount)]
        : [],
    ),
  );
  const amounts = [...rows.map(row => String(row.cryptoAmount)), ...waiting];
  if (amounts.length === 0) return undefined;

  const booked = rows.map(row => ({
    amount: row.amount,
    currency: row.currency,
    day: formatDay(new Date(row.transactionDate)),
  }));
  let value: number | null = null;
  if (waiting.length === 0 && booked.every(row => row.amount !== null)) {
    const convert = await loadDayConverter(deps.exchangeRates, currency, booked, workspaceId);
    value = sumRowsOrNull(convert, booked, currency);
  }
  // `numeric` prints every decimal place: 0.120000000000000000 reads 0.12.
  const sum = amounts.reduce((total, amount) => addDecimals(total, amount), '0');
  return { amount: sum.includes('.') ? sum.replace(/\.?0+$/, '') : sum, value };
}
