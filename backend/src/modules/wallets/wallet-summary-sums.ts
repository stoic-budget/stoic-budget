import type { WalletItem } from '../../contracts';
import { DEBT_WALLET_TYPES } from '../../entities/wallet.entity';
import {
  addAmount,
  type CurrencyAmounts,
  normalizeCurrencyCode,
} from '../exchange-rates/currency-converter';

/** What the active accounts hold and owe, per currency, before any conversion. */
export type AccountSums = {
  assets: CurrencyAmounts;
  /** What cards and loans owe, as positive amounts: only those below zero. */
  debts: CurrencyAmounts;
  /** Part of `assets`: a card or loan paid past zero, money the bank owes back. */
  overpaid: CurrencyAmounts;
  /** Currencies without a rate that leave an account with no balance: the totals wait for them. */
  noBalance: Set<string>;
};

/**
 * Each account by the sign of its own balance: a card or loan below zero is
 * owed, one above zero is held (and named as overpaid), so a card in credit
 * never shrinks what another card owes.
 */
export function sumAccounts(
  accounts: Pick<WalletItem, 'type' | 'currency' | 'balance' | 'unconvertedCurrencies'>[],
): AccountSums {
  const sums: AccountSums = {
    assets: new Map(),
    debts: new Map(),
    overpaid: new Map(),
    noBalance: new Set(),
  };
  for (const account of accounts) {
    const currency = normalizeCurrencyCode(account.currency);
    const isDebt = DEBT_WALLET_TYPES.includes(account.type);
    if (account.balance === null) {
      for (const code of account.unconvertedCurrencies) sums.noBalance.add(code);
    } else if (isDebt && account.balance < 0) {
      addAmount(sums.debts, currency, -account.balance);
    } else {
      if (isDebt) addAmount(sums.overpaid, currency, account.balance);
      addAmount(sums.assets, currency, account.balance);
    }
  }
  return sums;
}
