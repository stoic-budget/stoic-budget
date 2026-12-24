import type { Repository } from 'typeorm';
import { onlyCounted } from '../../common/utils/counted-transactions.util';
import { type Transaction, TransferPairKind } from '../../entities';
import { DEBT_WALLET_TYPES } from '../../entities/wallet.entity';
import { CASH_ACCOUNT_CODE, DEBTS_ACCOUNT_CODE } from '../balance/balance.service';
import { addAmount, normalizeCurrencyCode } from '../exchange-rates/currency-converter';
import type { InvestmentFlowsService } from '../investments/investment-flows.service';
import { toNumber } from './net-worth-math';

/** Per investment line id, per currency: what was paid into it over the window. */
export async function paidInBetween(
  flows: InvestmentFlowsService | undefined,
  workspaceId: string,
  from: string,
  to: string,
): Promise<Map<string, Map<string, number>>> {
  return flows ? flows.contributionsBetween(workspaceId, from, to) : new Map();
}

/** Per balance line code, per currency: what balance adjustments did to the line over a window. */
export type LineAdjustments = Map<string, Map<string, number>>;

/**
 * What the balance adjustments dated in (`from`, `to`] did to the cash line and
 * to the debts line, each in the line's own terms: cash goes up with an
 * adjustment that adds money, debts go down with it (the line reads what a card
 * or loan owes). The accounts are the ones those lines walk: active, counted in
 * net worth, cards and loans on the debts line, every other on cash.
 *
 * An adjustment makes a balance match the bank's. It is not money that came in
 * or went out, so the change split names it apart instead of calling it money.
 */
export async function adjustmentsIn(
  transactionRepository: Repository<Transaction>,
  workspaceId: string,
  from: string,
  to: string,
): Promise<LineAdjustments> {
  const rows = await onlyCounted(
    transactionRepository
      .createQueryBuilder('transaction')
      .leftJoin('transaction.statement', 'statement')
      .innerJoin(
        'transaction.wallet',
        'wallet',
        'wallet.workspaceId = transaction.workspaceId AND wallet.isActive = true AND wallet.includeInNetWorth = true',
      )
      .select('wallet.type IN (:...debtTypes)', 'debt')
      .addSelect('transaction.currency', 'currency')
      .addSelect(
        'COALESCE(SUM(transaction.credit), 0) - COALESCE(SUM(transaction.debit), 0)',
        'amount',
      )
      .where('transaction.workspaceId = :workspaceId', { workspaceId })
      .setParameter('debtTypes', [...DEBT_WALLET_TYPES]),
    'transaction',
  )
    .andWhere('transaction.transferPairKind = :adjustment', {
      adjustment: TransferPairKind.ADJUSTMENT,
    })
    .andWhere('transaction.transactionDate > :from', { from })
    .andWhere('transaction.transactionDate <= :to', { to })
    .groupBy('1, 2')
    .getRawMany<{ debt: boolean; currency: string; amount: string }>();

  const lines: LineAdjustments = new Map();
  for (const row of rows) {
    const code = row.debt ? DEBTS_ACCOUNT_CODE : CASH_ACCOUNT_CODE;
    const amounts = lines.get(code) ?? new Map<string, number>();
    lines.set(code, amounts);
    const amount = toNumber(row.amount);
    addAmount(amounts, normalizeCurrencyCode(row.currency), row.debt ? -amount : amount);
  }
  return lines;
}
