import type { Repository } from 'typeorm';
import type { Transaction } from '../../entities/transaction.entity';
import { WALLET_TYPES } from '../../entities/wallet.entity';
import { unassignedBalances } from '../balance/unassigned-rows';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { accountBalances, banksWithoutAccount, type CurrencyBalance } from './opening-balance';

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
