import type { Repository } from 'typeorm';
import { roundToScale } from '../../common/utils/money.util';
import type { Transaction } from '../../entities/transaction.entity';
import {
  SPENDABLE_WALLET_TYPES,
  WALLET_TYPES,
  type WalletType,
} from '../../entities/wallet.entity';
import { unassignedBalances } from '../balance/unassigned-rows';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { ownCurrency } from '../exchange-rates/own-currency';
import { UnratedRowsError } from '../insights/analyzers/unrated-rows';
import { walletLedgers } from '../wallets/wallet-ledger';

/**
 * `unrated` marks a currency some counted row of an account was in with no rate on its day: the
 * account's balance is unknown, so a sum over it is unknown and names the currency.
 */
export type CurrencyBalance = { currency: string; balance: string; unrated?: boolean };

/** Each row's amount converted (one after another) and added up. */
export async function sumConverted(
  rows: CurrencyBalance[],
  convert: (amount: string, currency: string) => Promise<number>,
): Promise<number> {
  let total = 0;
  for (const row of rows) {
    // An account with a row that had no rate on its day has no balance: a total of the rest is a lie.
    if (row.unrated) throw new UnratedRowsError(row.currency);
    total += await convert(row.balance, row.currency);
  }
  return total;
}

/** Whether the workspace has an active account, so balances are read rather than summed. */
export async function hasActiveAccounts(
  transactionRepo: Repository<Transaction>,
  workspaceId: string,
): Promise<boolean> {
  const [{ count }] = await transactionRepo.query(
    'SELECT COUNT(*)::int AS count FROM wallets WHERE workspace_id = $1 AND is_active',
    [workspaceId],
  );
  return count > 0;
}

/**
 * Today's balance of each active account of `walletTypes`, in its own
 * currency, as the Accounts page reads it (`walletLedgers`): a row booked in
 * another currency is converted at its own day's rate, never added 1:1.
 */
export async function accountBalances(
  transactionRepo: Repository<Transaction>,
  exchangeRates: ExchangeRatesService,
  workspaceId: string,
  walletTypes: readonly WalletType[],
): Promise<
  Array<{ id: string; name: string; currency: string; balance: number; unconverted: string[] }>
> {
  const wallets: Array<{ id: string; name: string; currency: string; initial_balance: string }> =
    await transactionRepo.query(
      `SELECT w.id, w.name, w.currency, w.initial_balance FROM wallets w
        WHERE w.workspace_id = $1 AND w.is_active AND w.type = ANY($2)
        ORDER BY w.name, w.id`,
      [workspaceId, [...walletTypes]],
    );
  const ledgers = await walletLedgers(transactionRepo, exchangeRates, workspaceId, wallets);
  return wallets.map(({ initial_balance, ...wallet }) => ({
    ...wallet,
    balance: (Number(initial_balance) || 0) + (ledgers.get(wallet.id)?.net ?? 0),
    unconverted: ledgers.get(wallet.id)?.unconverted ?? [],
  }));
}

/**
 * The latest closing balance of each bank no account holds yet: what a statement says is there,
 * which already contains every row of it, so those rows are not added again.
 */
export function banksWithoutAccount(
  transactionRepo: Repository<Transaction>,
  workspaceId: string,
): Promise<CurrencyBalance[]> {
  return transactionRepo.query(
    `SELECT latest.currency, latest.balance_end AS balance
         FROM (
           SELECT DISTINCT ON (s.bank_name, s.account_number, s.currency) s.currency, s.balance_end
             FROM statements s
            WHERE s.workspace_id = $1 AND s.deleted_at IS NULL AND s.balance_end IS NOT NULL
              AND s.status IN ('parsed', 'validated', 'completed') AND s.wallet_id IS NULL
              AND NOT EXISTS (
                SELECT 1 FROM transactions held
                 WHERE held.statement_id = s.id AND held.wallet_id IS NOT NULL
              )
            ORDER BY s.bank_name, s.account_number, s.currency,
              COALESCE(s.statement_date_to, s.created_at::date) DESC, s.created_at DESC
         ) latest`,
    [workspaceId],
  ) as Promise<CurrencyBalance[]>;
}

/**
 * Everything held by the accounts of `walletTypes`, per currency and not yet converted: each
 * active account (opening balance and its counted rows, as the Accounts page reads it), the
 * latest closing balance of each bank no account holds yet, and the counted rows booked to no
 * account that no such statement covers. The banks and the rows belong to no account type, so
 * they are in every figure, whichever types it counts.
 */
export async function totalHeld(
  transactionRepo: Repository<Transaction>,
  exchangeRates: ExchangeRatesService,
  workspaceId: string,
  walletTypes: readonly WalletType[] = WALLET_TYPES,
): Promise<CurrencyBalance[]> {
  const [accounts, unassigned, banks] = await Promise.all([
    accountBalances(transactionRepo, exchangeRates, workspaceId, walletTypes),
    unassignedBalances(transactionRepo, exchangeRates, workspaceId),
    banksWithoutAccount(transactionRepo, workspaceId),
  ]);
  const held = new Map<string, number>();
  for (const account of accounts) {
    held.set(account.currency, (held.get(account.currency) ?? 0) + account.balance);
  }
  for (const row of unassigned) {
    held.set(row.currency, (held.get(row.currency) ?? 0) + Number(row.balance));
  }
  // A statement with no currency code is in the workspace currency, and `eur` is `EUR`.
  for (const row of banks) {
    const currency = await ownCurrency(exchangeRates, workspaceId, row.currency);
    held.set(currency, (held.get(currency) ?? 0) + Number(row.balance));
  }
  const unrated = new Set(accounts.flatMap(account => account.unconverted));
  return [
    ...[...held].map(([currency, balance]) => ({ currency, balance: String(balance) })),
    ...[...unrated].map(currency => ({ currency, balance: '0', unrated: true })),
  ];
}

/**
 * The money there is today: what the everyday accounts hold minus what the cards owe (savings
 * and deposits are not for spending), the closing balance of each bank no account holds yet,
 * and the rows booked to no account. A reserve reads savings and deposits too.
 */
export async function spendableBalance(
  transactionRepo: Repository<Transaction>,
  exchangeRates: ExchangeRatesService,
  workspaceId: string,
  {
    convert,
    walletTypes = SPENDABLE_WALLET_TYPES,
  }: {
    convert: (amount: string, currency: string) => Promise<number>;
    /** Which accounts count; a reserve reads savings and deposits too. */
    walletTypes?: readonly WalletType[];
  },
): Promise<number> {
  const held = await totalHeld(transactionRepo, exchangeRates, workspaceId, walletTypes);
  return roundToScale(await sumConverted(held, convert));
}
