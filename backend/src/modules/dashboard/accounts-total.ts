import type { Repository } from 'typeorm';
import { countedSql } from '../../common/utils/counted-transactions.util';
import type { Transaction } from '../../entities/transaction.entity';
import { WALLET_TYPES } from '../../entities/wallet.entity';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { accountBalances, banksWithoutAccount, type CurrencyBalance } from './opening-balance';

/**
 * What the counted rows booked to no account add, per currency, counted as an account counts
 * its rows (`countedSql`, no transfer or budget filter): a row moved from no account into one,
 * or one leg of a transfer between the two, leaves the total where it was. The rows of a bank
 * statement that states its closing balance are left out: `banksWithoutAccount` has them.
 */
export async function unassignedBalances(
  transactions: Repository<Transaction>,
  workspaceId: string,
): Promise<CurrencyBalance[]> {
  return transactions.query(
    `SELECT t.currency, SUM(COALESCE(t.credit, 0) - COALESCE(t.debit, 0)) AS balance
       FROM transactions t
      WHERE t.workspace_id = $1 AND t.wallet_id IS NULL AND ${countedSql('t')}
        AND NOT EXISTS (
          SELECT 1 FROM statements s
           WHERE s.id = t.statement_id AND s.deleted_at IS NULL AND s.balance_end IS NOT NULL
             AND s.status IN ('parsed', 'validated', 'completed') AND s.wallet_id IS NULL
             AND NOT EXISTS (
               SELECT 1 FROM transactions held
                WHERE held.statement_id = s.id AND held.wallet_id IS NOT NULL
             )
        )
      GROUP BY t.currency`,
    [workspaceId],
  );
}

/**
 * Everything held, per currency and not yet converted: each active account (opening balance
 * and its counted rows, as the Accounts page reads it), the closing balance of each bank no
 * account holds yet, and the rows booked to no account that no such statement covers.
 * Cards and loans are in at their negative balance.
 */
export async function totalHeld(
  transactions: Repository<Transaction>,
  exchangeRates: ExchangeRatesService,
  workspaceId: string,
): Promise<CurrencyBalance[]> {
  const [accounts, unassigned, banks] = await Promise.all([
    accountBalances(transactions, exchangeRates, workspaceId, WALLET_TYPES),
    unassignedBalances(transactions, workspaceId),
    banksWithoutAccount(transactions, workspaceId),
  ]);
  const held = new Map<string, number>();
  for (const account of accounts) {
    held.set(account.currency, (held.get(account.currency) ?? 0) + account.balance);
  }
  for (const row of [...unassigned, ...banks]) {
    held.set(row.currency, (held.get(row.currency) ?? 0) + Number(row.balance));
  }
  return [...held].map(([currency, balance]) => ({ currency, balance: String(balance) }));
}
