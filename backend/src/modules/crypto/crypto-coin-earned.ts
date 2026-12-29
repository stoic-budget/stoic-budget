import { In, type Repository } from 'typeorm';
import { addDays, formatDay, toDay } from '../../common/recurrence/date-only';
import { onlyCounted } from '../../common/utils/counted-transactions.util';
import { roundToScale } from '../../common/utils/money.util';
import type { CryptoCoinDetail } from '../../contracts';
import type { CryptoPrice } from '../../entities/crypto-price.entity';
import type { CryptoWallet } from '../../entities/crypto-wallet.entity';
import { type Transaction, TransactionType } from '../../entities/transaction.entity';
import { type DayConvert, loadDayConverter, wasLeftOut } from '../exchange-rates/day-converter';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import type { ExchangeName } from './crypto-exchange-csv';
import { FREE_HISTORY_DAYS } from './crypto-price.service';
import { isReward } from './crypto-rewards';
import { addDecimals } from './crypto-transfer.mapper';

/**
 * A booked reward's money before it was rounded to cents: its coins at the day's stored USD
 * price, taken only when it is within half a cent of what was booked. A year of tiny daily
 * rewards then adds up, and money the file stated itself stays as booked.
 */
function unrounded(
  convert: DayConvert,
  row: { amount: number | null; currency: string; day: string; coins: number },
  usd: number | undefined,
): number {
  const booked = convert(row.amount, row.currency, row.day);
  if (usd === undefined) return booked;
  const atPrice = { amount: row.coins * usd, currency: 'USD' };
  const value = convert(atPrice.amount, 'USD', row.day);
  if (wasLeftOut(convert, atPrice, value)) return booked;
  return Math.abs(value - booked) <= convert(0.005, row.currency, row.day) + 1e-9 ? value : booked;
}

/**
 * What a coin earned over the chart's year. A stored reward is worth what it was booked at,
 * the price of its day (`unrounded`); one still waiting for a coin, a price or a rate adds its coins and
 * leaves the money unknown.
 */
export async function coinEarned(
  deps: {
    transactions: Repository<Transaction>;
    exchangeRates: ExchangeRatesService;
    priceRepo: Repository<CryptoPrice>;
  },
  wallets: Array<Pick<CryptoWallet, 'label' | 'awaitingCoin' | 'awaitingRate'>>,
  {
    workspaceId,
    asset,
    coinId,
    currency,
  }: { workspaceId: string; asset: string; coinId: string | null; currency: string },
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
  const pending = wallets.flatMap(wallet =>
    [...(wallet.awaitingCoin ?? []), ...(wallet.awaitingRate ?? [])].flatMap(({ entry }) =>
      entry && entry.asset === asset
        ? [{ entry, exchange: wallet.label as ExchangeName }]
        : [],
    ),
  );
  const waiting = pending
    .filter(({ entry, exchange }) => entry.date >= from && isReward(exchange, entry))
    .map(({ entry }) => entry);
  if (rows.length + waiting.length === 0) return undefined;

  // A commission the exchange charged on the reward's own file row (Kraken's `fee` column,
  // stored beside it) comes off: the line says what arrived. Both stay as booked.
  const feeRefs = new Set([
    ...rows.map(row => feeRefOf(row.documentNumber ?? '')),
    ...waiting.map(entry => feeRefOf(entry.reference)),
  ]);
  const fees = await onlyCounted(
    deps.transactions
      .createQueryBuilder('t')
      .where('t.workspaceId = :workspaceId', { workspaceId })
      .andWhere('t.cryptoAsset = :asset', { asset })
      .andWhere("t.cryptoLeg = 'fee'")
      .andWhere("t.cryptoTxHash LIKE 'csv:%'"),
    't',
  )
    .andWhere('t.documentNumber IN (:...feeRefs)', { feeRefs: [...feeRefs] })
    .getMany();
  // Only its own wallet's: two accounts may name their rows alike.
  const ownFees = fees.filter(fee =>
    rows.some(
      row =>
        row.cryptoWalletId === fee.cryptoWalletId &&
        feeRefOf(row.documentNumber ?? '') === fee.documentNumber,
    ),
  );
  const waitingFees = pending
    .map(({ entry }) => entry)
    .filter(entry => entry.kind === 'fee' && feeRefs.has(entry.reference));

  const amounts = [
    ...rows.map(row => String(row.cryptoAmount)),
    ...waiting.map(entry => String(entry.amount)),
    ...ownFees.map(fee => `-${fee.cryptoAmount}`),
    ...waitingFees.map(entry => String(entry.amount)),
  ];
  const booked = [...rows, ...ownFees].map(row => ({
    amount: row.amount === null || row.cryptoLeg !== 'fee' ? row.amount : -Number(row.amount),
    currency: row.currency,
    day: formatDay(new Date(row.transactionDate)),
    coins: row.cryptoLeg === 'fee' ? -Number(row.cryptoAmount) : Number(row.cryptoAmount),
  }));
  let value: number | null = null;
  if (waiting.length + waitingFees.length === 0 && booked.every(row => row.amount !== null)) {
    const prices = coinId
      ? await deps.priceRepo.findBy({ coingeckoId: coinId, priceDate: In(booked.map(r => r.day)) })
      : [];
    const usd = new Map(prices.map(price => [toDay(price.priceDate), Number(price.usd)]));
    const convert = await loadDayConverter(
      deps.exchangeRates,
      currency,
      [...booked, ...booked.map(row => ({ currency: 'USD', day: row.day }))],
      workspaceId,
    );
    if (!booked.some(row => wasLeftOut(convert, row, convert(row.amount, row.currency, row.day)))) {
      const total = booked.reduce((sum, row) => sum + unrounded(convert, row, usd.get(row.day)), 0);
      value = roundToScale(total, currency);
    }
  }
  // `numeric` prints every decimal place: 0.120000000000000000 reads 0.12.
  const sum = amounts.reduce((total, amount) => addDecimals(total, amount), '0');
  return { amount: sum.includes('.') ? sum.replace(/\.?0+$/, '') : sum, value };
}

/**
 * The reference of the fee booked from the same file row: `<row>|fee`, before the `#2` a
 * repeated row without an exchange id gets. Cut as `document_number` is.
 */
function feeRefOf(reference: string): string {
  return reference.replace(/(#\d+)?$/, '|fee$1').slice(0, 100);
}
