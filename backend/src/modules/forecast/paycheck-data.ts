import type { Repository } from 'typeorm';
import {
  countedSql,
  flowAmountSql,
  incomeSideSql,
  onlyFlows,
} from '../../common/utils/counted-transactions.util';
import { storedDecimal } from '../../common/utils/money.util';
import {
  PRIVACY_VIEWER_PARAM,
  readablePrivateSql,
} from '../../common/utils/transaction-privacy.util';
import type { Transaction } from '../../entities/transaction.entity';
import { SPENDABLE_WALLET_TYPES } from '../../entities/wallet.entity';
import { unassignedBalances } from '../balance/unassigned-rows';
import {
  accountBalances,
  banksWithoutAccount,
  type CurrencyBalance,
} from '../dashboard/opening-balance';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import type { SubscriptionPayments } from './paycheck-commitments';

export interface IncomeHistoryRow {
  counterpartyName: string | null;
  amount: string;
  currency: string | null;
  transactionDate: string;
}

/**
 * Income rows since `since` that count (`onlyFlows`), without transfers.
 * Another member's private rows are left out altogether, not shown under a
 * placeholder: their payer must not become a payday someone else plans on.
 */
export function readIncomeRows(
  repo: Repository<Transaction>,
  workspaceId: string,
  viewerMemberId: string | null,
  since: string,
): Promise<IncomeHistoryRow[]> {
  const query = repo
    .createQueryBuilder('t')
    .select('t.counterparty_name', 'counterpartyName')
    .addSelect(flowAmountSql('t'), 'amount')
    .addSelect('t.currency', 'currency')
    .addSelect("TO_CHAR(t.transaction_date, 'YYYY-MM-DD')", 'transactionDate')
    .where('t.workspace_id = :workspaceId', { workspaceId });
  return onlyFlows(query, 't')
    .andWhere(incomeSideSql('t'))
    .andWhere('t.transfer_pair_id IS NULL')
    .andWhere(readablePrivateSql('t'))
    .andWhere('t.transaction_date >= :since', { since })
    .setParameter(PRIVACY_VIEWER_PARAM, viewerMemberId)
    .orderBy('t.transaction_date', 'ASC')
    .getRawMany<IncomeHistoryRow>();
}

export interface AccountRow {
  id: string;
  name: string;
  currency: string;
  balance: string;
  /** Currencies of rows with no rate on their day: the balance above leaves them out. */
  unconverted: string[];
}

/** Active spending accounts with today's counted balance, as `spendableBalance` reads them. */
export async function readSpendingAccounts(
  repo: Repository<Transaction>,
  exchangeRates: ExchangeRatesService,
  workspaceId: string,
): Promise<AccountRow[]> {
  const accounts = await accountBalances(repo, exchangeRates, workspaceId, SPENDABLE_WALLET_TYPES);
  return accounts.map(account => ({
    ...account,
    balance: storedDecimal(account.balance, account.currency),
  }));
}

/**
 * The money no account holds, as the default starting cash sums it (`totalHeld`): the latest
 * closing balance of each bank no account holds yet and the counted rows booked to no account.
 * It has no chip of its own, so a hand-picked set of accounts keeps it too (#1372).
 */
export async function readOutsideAccounts(
  repo: Repository<Transaction>,
  workspaceId: string,
): Promise<CurrencyBalance[]> {
  const [unassigned, banks] = await Promise.all([
    unassignedBalances(repo, workspaceId),
    banksWithoutAccount(repo, workspaceId),
  ]);
  return [...unassigned, ...banks];
}

/**
 * Currencies the plan converts besides the accounts and the income: open
 * bills and receivables, active subscriptions, goals still ahead and the
 * money no account holds, which every starting cash sums (`readOutsideAccounts`:
 * banks no account holds yet and the counted rows booked to no account).
 */
export async function readCommitmentCurrencies(
  repo: Repository<Transaction>,
  workspaceId: string,
  today: string,
): Promise<string[]> {
  const balances = `UNION
     SELECT DISTINCT s.currency FROM statements s
      WHERE s.workspace_id = $1 AND s.deleted_at IS NULL AND s.balance_end IS NOT NULL
        AND s.status IN ('parsed', 'validated', 'completed') AND s.wallet_id IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM transactions held
           WHERE held.statement_id = s.id AND held.wallet_id IS NOT NULL
        )
     UNION
     SELECT DISTINCT t.currency FROM transactions t
      WHERE t.workspace_id = $1 AND t.wallet_id IS NULL AND t.crypto_wallet_id IS NULL
        AND ${countedSql('t')}`;
  const rows: Array<{ currency: string | null }> = await repo.query(
    `SELECT DISTINCT currency FROM payables
      WHERE workspace_id = $1 AND deleted_at IS NULL
        AND status IN ('to_pay', 'scheduled', 'overdue', 'partially_paid')
     UNION
     SELECT DISTINCT currency FROM subscriptions WHERE workspace_id = $1 AND status = 'active'
     UNION
     SELECT DISTINCT currency FROM goals
      WHERE workspace_id = $1 AND deleted_at IS NULL AND target_date >= $2::date
        AND completed_at IS NULL
     ${balances}`,
    [workspaceId, today],
  );
  return rows.map(row => row.currency ?? '').filter(Boolean);
}

/** The payments recorded for each subscription, newest first, to spot a charge paid before its date. */
export async function readSubscriptionPayments(
  repo: Repository<Transaction>,
  workspaceId: string,
  subscriptionIds: string[],
): Promise<Map<string, SubscriptionPayments>> {
  if (subscriptionIds.length === 0) return new Map();
  const rows: Array<{ id: string; dates: string[] | null; frequency: string }> = await repo.query(
    `SELECT s.id, s.frequency::text AS frequency,
            ARRAY_AGG(TO_CHAR(c.charge_date, 'YYYY-MM-DD') ORDER BY c.charge_date DESC)
              FILTER (WHERE c.id IS NOT NULL) AS dates
       FROM subscriptions s
       LEFT JOIN subscription_charges c
         ON c.subscription_id = s.id AND c.workspace_id = s.workspace_id
      WHERE s.workspace_id = $1 AND s.id = ANY($2::uuid[])
      GROUP BY s.id, s.frequency`,
    [workspaceId, subscriptionIds],
  );
  return new Map(
    rows.map(row => [row.id, { paymentDates: row.dates ?? [], frequency: row.frequency }]),
  );
}

/** A spending account as the plan lists it: no balance while a row of it has no rate. */
export function planAccount(
  account: AccountRow,
  selected: boolean,
): {
  id: string;
  name: string;
  currency: string;
  balance: number | null;
  unconvertedCurrencies?: string[];
  selected: boolean;
} {
  const unknown = account.unconverted.length > 0;
  return {
    id: account.id,
    name: account.name,
    currency: account.currency,
    balance: unknown ? null : Number.parseFloat(account.balance) || 0,
    ...(unknown ? { unconvertedCurrencies: account.unconverted } : {}),
    selected,
  };
}
