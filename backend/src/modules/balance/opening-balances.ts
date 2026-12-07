import type { Repository } from 'typeorm';
import type { BalanceAccount } from '../../entities/balance-account.entity';
import { BalanceAccountType } from '../../entities/balance-account.entity';
import type { Statement } from '../../entities/statement.entity';
import type { Transaction } from '../../entities/transaction.entity';
import type { Wallet } from '../../entities/wallet.entity';
import {
  addAmount,
  type CurrencyAmounts,
  normalizeCurrencyCode,
} from '../exchange-rates/currency-converter';
import { statementCashSeries } from './balance-cash-series';
import { coveredRowsBalances } from './unassigned-rows';

export const OPENING_BALANCES_CODE = 'EQUITY_OPENING_BALANCES';

/**
 * What stood in the accounts before their first row, and in the banks no account holds, that the
 * rows do not explain: each active account's opening balance (a debt's is negative), plus the
 * closing balance of each bank no account holds, less the rows that balance contains.
 */
export async function openingBalances(
  repositories: {
    wallets: Repository<Wallet>;
    statements: Repository<Statement>;
    transactions: Repository<Transaction>;
  },
  workspaceId: string,
  date: string,
): Promise<CurrencyAmounts> {
  const [wallets, banks, covered] = await Promise.all([
    repositories.wallets.find({
      where: { workspaceId, isActive: true },
      select: { id: true, initialBalance: true, currency: true },
    }),
    statementCashSeries(repositories.statements, workspaceId, [date]),
    coveredRowsBalances(repositories.transactions, workspaceId, date),
  ]);
  const openings: CurrencyAmounts = new Map();
  for (const wallet of wallets) {
    addAmount(openings, normalizeCurrencyCode(wallet.currency), Number(wallet.initialBalance) || 0);
  }
  for (const [currency, amount] of banks.get(date) ?? []) {
    addAmount(openings, currency, amount);
  }
  for (const [currency, amount] of covered) {
    addAmount(openings, currency, -amount);
  }
  return openings;
}

/**
 * Money that was there before the books start is equity too: without this line the accounts'
 * opening balances and the banks' closing balances would sit in assets and in no equity line.
 */
export function addOpeningBalancesLine(
  accounts: BalanceAccount[],
  nodesById: Map<string, { children: unknown[] }>,
): void {
  const section = accounts.find(account => account.code === 'EQUITY_SECTION');
  const node = section ? nodesById.get(section.id) : undefined;
  node?.children.push({
    id: OPENING_BALANCES_CODE,
    code: OPENING_BALANCES_CODE,
    name: 'Начальные остатки',
    nameEn: 'Opening balances',
    nameKk: 'Бастапқы қалдықтар',
    accountType: BalanceAccountType.EQUITY,
    isEditable: false,
    isAutoComputed: true,
    isExpandable: false,
    amount: 0,
    children: [],
    position: 3,
  });
}
