import type { Repository } from 'typeorm';
import { onlyCounted } from '../../common/utils/counted-transactions.util';
import type { Transaction, Wallet } from '../../entities';
import {
  addAmount,
  type CurrencyAmounts,
  CurrencyConverter,
  normalizeCurrencyCode,
} from '../exchange-rates/currency-converter';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { toDateOnly } from '../wallets/wallet-ledger';
import { alignTransferLegs, type CashMovement, loadTransferLegs } from './balance-transfer-legs';

/** Accounts over time, as the Accounts page reads each of them, for cash, debts and net worth. */

/** Per currency of rows left out for want of a rate, the earliest of their days. */
export type LeftOutDays = Map<string, string>;

/** Where a wallet series reads its rows and the rates of their days. */
export type CashSources = {
  transactions: Repository<Transaction>;
  exchangeRates: ExchangeRatesService;
};

type SeriesWallet = Pick<Wallet, 'id' | 'initialBalance' | 'currency'>;

/** A net movement on one account on one day. */
type AccountMovement = CashMovement & { walletId: string };

const toNumber = (value: unknown): number => {
  const parsed = typeof value === 'string' ? Number.parseFloat(value) : value;
  return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : 0;
};

const emptySeries = (dates: string[]) =>
  new Map<string, CurrencyAmounts>(dates.map(date => [date, new Map()]));

/**
 * Each movement in its account's currency at the rate of its own day, as the
 * Accounts page (`walletLedgers`) reads it; one without a rate is left out,
 * never added 1:1, and its currency goes into `missing`. One rate lookup per
 * foreign currency and day, not per chart day.
 */
async function inAccountCurrency(
  exchangeRates: ExchangeRatesService,
  workspaceId: string,
  currencyOf: Map<string, string>,
  movements: AccountMovement[],
  missing?: LeftOutDays,
): Promise<AccountMovement[]> {
  const converters = new Map<string, CurrencyConverter>();
  for (const target of new Set(currencyOf.values())) {
    const needed = movements.filter(
      movement => currencyOf.get(movement.walletId) === target && movement.currency !== target,
    );
    converters.set(
      target,
      await CurrencyConverter.load(exchangeRates, target, needed, workspaceId),
    );
  }
  const converted = movements.map(({ walletId, date, currency, amount }) => {
    const converter = converters.get(currencyOf.get(walletId) ?? '') as CurrencyConverter;
    return {
      walletId,
      date,
      currency: converter.target,
      amount: converter.convert(amount, currency, date),
    };
  });
  for (const converter of converters.values()) {
    for (const { currency, firstDay } of converter.missingFrom) {
      const known = missing?.get(currency);
      if (known === undefined || firstDay < known) missing?.set(currency, firstDay);
    }
  }
  return converted;
}

/** What a walk keeps up: every movement in, in day order, and a figure per date out. */
type Tally = {
  move(walletId: string, currency: string, amount: number): void;
  close(date: string): void;
};

/**
 * Walks the opening balances and movements of `wallets` up to each of
 * `dates` into `tally`, in one pass: transfers between them are aligned as
 * one event. Every day is the row's own day read by local parts, as
 * `walletLedgers` reads it, so east of UTC a row is neither placed nor
 * converted a day early. Currencies of rows left out for want of a rate on
 * their day go into `missing`: a balance is short of them from that day on.
 */
async function walkWallets(
  { transactions: transactionRepository, exchangeRates }: CashSources,
  workspaceId: string,
  wallets: SeriesWallet[],
  dates: string[],
  tally: Tally,
  missing?: LeftOutDays,
): Promise<void> {
  const walletIds = wallets.map(wallet => wallet.id);
  const to = dates[dates.length - 1];

  const [rows, transferLegs] = await Promise.all([
    onlyCounted(
      transactionRepository
        .createQueryBuilder('transaction')
        .leftJoin('transaction.statement', 'statement')
        .select('transaction.walletId', 'walletId')
        .addSelect('transaction.transactionDate', 'date')
        .addSelect('transaction.currency', 'currency')
        .addSelect('COALESCE(SUM(transaction.credit), 0)', 'credit')
        .addSelect('COALESCE(SUM(transaction.debit), 0)', 'debit')
        .where('transaction.workspaceId = :workspaceId', { workspaceId }),
      'transaction',
    )
      .andWhere('transaction.walletId IN (:...walletIds)', { walletIds })
      .andWhere('transaction.transactionDate <= :to', { to })
      .andWhere('(transaction.statementId IS NULL OR statement.deletedAt IS NULL)')
      .groupBy('transaction.walletId')
      .addGroupBy('transaction.transactionDate')
      .addGroupBy('transaction.currency')
      .orderBy('transaction.transactionDate', 'ASC')
      .getRawMany<{
        walletId: string;
        date: string | Date;
        currency: string;
        credit: string;
        debit: string;
      }>(),
    loadTransferLegs(transactionRepository, workspaceId, walletIds, to),
  ]);

  // Rows and transfer legs alike in their account's currency, so a leg's
  // correction moves exactly what its row added, on the same day.
  const booked = [...rows, ...transferLegs].map(row => ({
    walletId: row.walletId,
    date: toDateOnly(row.date) as string,
    currency: normalizeCurrencyCode(row.currency),
    amount: toNumber(row.credit) - toNumber(row.debit),
  }));
  const converted = await inAccountCurrency(
    exchangeRates,
    workspaceId,
    new Map(wallets.map(wallet => [wallet.id, normalizeCurrencyCode(wallet.currency)])),
    booked,
    missing,
  );
  const movements = converted.slice(0, rows.length);
  const legs = transferLegs.map((leg, index) => {
    const { date, currency, amount } = converted[rows.length + index];
    return { ...leg, date, currency, credit: String(amount), debit: '0' };
  });
  movements.push(...alignTransferLegs(legs));
  movements.sort((left, right) => left.date.localeCompare(right.date));

  for (const wallet of wallets) {
    tally.move(wallet.id, normalizeCurrencyCode(wallet.currency), toNumber(wallet.initialBalance));
  }
  let index = 0;
  for (const date of dates) {
    while (index < movements.length && movements[index].date <= date) {
      const { walletId, currency, amount } = movements[index];
      tally.move(walletId, currency, amount);
      index += 1;
    }
    tally.close(date);
  }
}

/** The balance of `wallets` together at each of `dates`, per currency; empty without wallets. */
export async function walletCashSeries(
  sources: CashSources,
  workspaceId: string,
  wallets: SeriesWallet[],
  dates: string[],
  missing?: LeftOutDays,
): Promise<Map<string, CurrencyAmounts>> {
  if (wallets.length === 0) {
    return emptySeries(dates);
  }
  const running: CurrencyAmounts = new Map();
  const series = new Map<string, CurrencyAmounts>();
  await walkWallets(
    sources,
    workspaceId,
    wallets,
    dates,
    {
      move: (_walletId, currency, amount) => addAmount(running, currency, amount),
      close: date => series.set(date, new Map(running)),
    },
    missing,
  );
  return series;
}

/**
 * What debts owe at each date, per currency, as positive amounts: all of them,
 * and the cards'. A card or loan paid past zero owes nothing that day; its
 * balance is `credit`, money the bank owes back, which counts as held.
 */
export type DebtSeries = {
  total: Map<string, CurrencyAmounts>;
  cards: Map<string, CurrencyAmounts>;
  credit: Map<string, CurrencyAmounts>;
};

/**
 * What the debt accounts `wallets` owe, in one walk, so a transfer between a
 * card and a loan stays one event and every card row is read once. Each
 * account is split by the sign of its own balance on each day, so one card in
 * credit never shrinks what another owes.
 */
export async function debtSeries(
  sources: CashSources,
  workspaceId: string,
  wallets: Array<SeriesWallet & Pick<Wallet, 'type'>>,
  dates: string[],
  missing?: LeftOutDays,
): Promise<DebtSeries> {
  const result: DebtSeries = {
    total: emptySeries(dates),
    cards: emptySeries(dates),
    credit: emptySeries(dates),
  };
  if (wallets.length === 0) return result;
  // One running balance per account, and the sums kept up as each one moves:
  // a day costs its movements, not a pass over every account. While a balance
  // stays at or below zero its movement is added as it is, negated, exactly as
  // the cards and other sums were kept before overpaid accounts were split off,
  // so the same rows give the same cents; only a crossing of zero is clamped.
  const isCard = new Set(wallets.filter(w => w.type === 'credit_card').map(w => w.id));
  const balances = new Map<string, number>();
  const cardsOwed: CurrencyAmounts = new Map();
  const otherOwed: CurrencyAmounts = new Map();
  const held: CurrencyAmounts = new Map();
  const move = (walletId: string, currency: string, amount: number) => {
    const before = balances.get(walletId) ?? 0;
    const after = before + amount;
    balances.set(walletId, after);
    const owed = isCard.has(walletId) ? cardsOwed : otherOwed;
    const staysOwed = before <= 0 && after <= 0;
    addAmount(owed, currency, staysOwed ? -amount : Math.max(0, -after) - Math.max(0, -before));
    if (staysOwed && !held.has(currency)) return;
    addAmount(held, currency, Math.max(0, after) - Math.max(0, before));
  };
  const close = (date: string) => {
    const total: CurrencyAmounts = new Map(cardsOwed);
    for (const [currency, amount] of otherOwed) addAmount(total, currency, amount);
    result.total.set(date, total);
    result.cards.set(date, new Map(cardsOwed));
    result.credit.set(date, new Map(held));
  };
  await walkWallets(sources, workspaceId, wallets, dates, { move, close }, missing);
  return result;
}
