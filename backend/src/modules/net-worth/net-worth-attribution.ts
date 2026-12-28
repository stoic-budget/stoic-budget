import type { Repository } from 'typeorm';
import {
  flowAmountSql,
  incomeSideSql,
  onlyCounted,
} from '../../common/utils/counted-transactions.util';
import { roundToScale } from '../../common/utils/money.util';
import type { NetWorthAttribution, NetWorthAttributionRow, NetWorthSavings } from '../../contracts';
import { type BalanceAccount, BalanceAccountType, type Transaction } from '../../entities';
import { CASH_ACCOUNT_CODE, DEBTS_ACCOUNT_CODE } from '../balance/balance.service';
import { balanceAccountName } from '../balance/balance-account-name';
import { isoDate } from '../balance/snapshot-series';
import {
  type CurrencyConverter,
  normalizeCurrencyCode,
} from '../exchange-rates/currency-converter';
import { wasLeftOut } from '../exchange-rates/day-converter';
import { sumKnown, toNumber } from './net-worth-math';
import type { LineAdjustments } from './net-worth-moves';

/** The kinds of change, in the order the page lists them. */
const KINDS = ['money', 'adjustment', 'revaluation', 'fx'] as const;

/**
 * Where the change over the window came from.
 *
 * For a line worth `A` in its own currency at a rate `R`, the move splits
 * without a remainder into what the line itself did, valued at the rate it
 * started the window on, and what the rate did to what the line ended with:
 *
 *     A₁R₁ − A₀R₀ = (A₁ − A₀)·R₀ + A₁·(R₁ − R₀)
 *
 * The first term is the line's own doing, the second is the currency's. For
 * cash the first term is money that came in or went out; for an investment
 * account it is what was paid in plus what the market did, and the paid-in
 * part is known from the contributions linked to it. Everything else only
 * ever moves when someone types a new value, so that is all revaluation.
 *
 * Money moved between the user's own accounts cancels: it leaves cash and
 * arrives as a contribution, so `money` is what came in from outside. A
 * balance adjustment moved cash or a debt without any money coming in or
 * going out: it is its own kind, `adjustment`, never `money`.
 */
export function buildAttribution(input: {
  contributions: Map<string, Map<string, number>>;
  /** Per line code and currency, what balance adjustments did to the line (`adjustedIn`). */
  adjustments?: LineAdjustments;
  leaves: BalanceAccount[];
  nativeAt: (leaf: BalanceAccount, date: string) => Map<string, number>;
  converter: CurrencyConverter;
  from: string;
  to: string;
  /** Null when either end of the window is unknown: then no split of it is. */
  change: number | null;
  /** The lines' values, null where one holds an amount without a rate. */
  valueAt: (accountId: string, code: string, date: string) => number | null;
  locale?: string;
}): NetWorthAttribution {
  const { contributions, leaves, nativeAt, from, to, change, valueAt, locale } = input;
  // Gaps of its own: what the split leaves out is named beside the split, not the total.
  const converter = input.converter.withOwnGaps();
  const adjustments = input.adjustments ?? new Map<string, Map<string, number>>();
  let splitUnknown = change === null;

  // A rate looked up for its own sake names no gap: a line that held 0 of a currency lost nothing.
  // An amount without one is named where it is converted (the line's value, `paid` below).
  const rate = (code: string, date: string): number =>
    converter.hasRate(code, date) ? converter.convert(1, code, date) : 0;
  const byAccount: NetWorthAttributionRow[] = [];
  let money = 0;
  let revaluation = 0;
  let adjusted = 0;
  let anyAdjusted = false;

  for (const leaf of leaves) {
    const sign =
      leaf.accountType === BalanceAccountType.ASSET
        ? 1
        : leaf.accountType === BalanceAccountType.LIABILITY
          ? -1
          : 0;
    if (sign === 0) {
      continue;
    }

    const opening = nativeAt(leaf, from);
    const closing = nativeAt(leaf, to);
    const paidIn = contributions.get(leaf.id) ?? new Map<string, number>();
    let own = 0;
    let rates = 0;
    let contributed = 0;
    let corrected = 0;

    // An adjustment's currency too, should the line not hold it (yet, or any more).
    const adjustedCodes = adjustments.get(leaf.code)?.keys() ?? [];
    const codes = [...opening.keys(), ...closing.keys(), ...paidIn.keys(), ...adjustedCodes];
    for (const code of new Set(codes)) {
      const before = opening.get(code) ?? 0;
      const after = closing.get(code) ?? 0;
      const opened = rate(code, from);
      const closed = rate(code, to);

      if (opened > 0 && closed > 0) {
        own += (after - before) * opened;
        rates += after * (closed - opened);
      } else {
        // No rate at one end of the window: there is no rate *move* to speak
        // of, and calling the whole thing a currency effect would be a lie.
        // The line simply was not valuable here before, or is not now.
        own += after * closed - before * opened;
      }
      const paid = paidIn.get(code) ?? 0;
      // What was paid in without a rate is part of the split, not of the line's value.
      splitUnknown ||= paid !== 0 && !(opened > 0 || closed > 0);
      // Without a rate at either end, the gap is named from the window's start: a rate set there
      // reaches every later day.
      contributed += converter.convert(paid, code, opened > 0 || closed === 0 ? from : to);
      // Valued as the line's own move is, at the rate the window opened on.
      corrected += (adjustments.get(leaf.code)?.get(code) ?? 0) * (opened > 0 ? opened : closed);
    }

    // Cash and card or loan debts move with the user's own rows: all of it is money moved,
    // but for the balance adjustments, which moved no money.
    const booked = leaf.code === CASH_ACCOUNT_CODE || leaf.code === DEBTS_ACCOUNT_CODE;
    const correction = booked ? corrected : 0;
    anyAdjusted ||= booked && adjustments.has(leaf.code);
    const moved = booked ? own - correction : contributed;
    money += sign * moved;
    adjusted += sign * correction;
    revaluation += sign * (own - moved - correction);

    byAccount.push({
      id: leaf.id,
      code: leaf.code,
      name: balanceAccountName(leaf, locale),
      amount:
        valueAt(leaf.id, leaf.code, from) === null || valueAt(leaf.id, leaf.code, to) === null
          ? null
          : sign * (own + rates),
    });
  }

  const rows = byAccount
    .map(row => ({ ...row, amount: row.amount === null ? null : roundToScale(row.amount) }))
    .filter(row => row.amount !== 0)
    .sort((left, right) => Math.abs(right.amount ?? 0) - Math.abs(left.amount ?? 0));

  // A table that does not add up to the figure above it is worse than no
  // table: the pennies lost to rounding go to the largest line, and the last
  // kind absorbs them the same way.
  const total = sumKnown(rows.map(row => row.amount));
  if (change !== null && total !== null && rows.length > 0) {
    const residual = roundToScale(change - total);
    const largest = rows[0].amount ?? 0;
    if (residual !== 0) rows[0] = { ...rows[0], amount: roundToScale(largest + residual) };
  }

  if (change === null || splitUnknown) {
    // Balance adjustments are named only in a window that had some.
    const kinds = anyAdjusted ? KINDS : KINDS.filter(kind => kind !== 'adjustment');
    return {
      byAccount: rows,
      byKind: kinds.map(kind => ({ kind, amount: null })),
      missing: converter.missingFrom,
    };
  }

  const movedTotal = roundToScale(money);
  const adjustedTotal = roundToScale(adjusted);
  const revaluedTotal = roundToScale(revaluation);
  const byKind = [
    { kind: 'money' as const, amount: movedTotal },
    { kind: 'adjustment' as const, amount: adjustedTotal },
    { kind: 'revaluation' as const, amount: revaluedTotal },
    {
      kind: 'fx' as const,
      amount: roundToScale(change - movedTotal - adjustedTotal - revaluedTotal),
    },
  ].filter(row => row.amount !== 0);

  return { byAccount: rows, byKind, missing: converter.missingFrom };
}

/**
 * What came in over the window, and the share of it still there at the end.
 *
 * `kept` is the money the attribution already found: everything that came
 * in from outside minus everything that went out, with moves between the
 * user's own accounts cancelling. Against income that is the savings rate,
 * the one number the whole early-retirement literature is about.
 *
 * Income is counted on the day it arrived, at that day's rate, and a leg of
 * a transfer or a reimbursement is not income however it is booked. Income
 * into an account left out of net worth is not counted either: what it keeps
 * is not in `kept`, so its income would only drag the rate down. Once moved
 * on into a counted account it is counted, as it is then part of `kept`.
 * A crypto row without an account is not income here either, even one that
 * settles a bill: the coins sit on the crypto line, of which `kept` reads only
 * what was paid for them (`cryptoPaidIn`), a move and not income.
 * Booked to an account (a rule, an edit), the cash line reads it, so it counts.
 */
export async function buildSavings(input: {
  transactionRepository: Repository<Transaction>;
  workspaceId: string;
  converter: CurrencyConverter;
  from: string;
  to: string;
  kept: number | null;
  /** Ids of the accounts set not to count in net worth. */
  leftOut: readonly string[];
}): Promise<NetWorthSavings> {
  const { transactionRepository, workspaceId, from, to, kept, leftOut } = input;
  // Gaps of its own: income left out is named beside the savings line, not the total.
  const converter = input.converter.withOwnGaps();
  // Income a person confirmed, the same rows the cash line counts.
  const rows = await onlyCounted(
    transactionRepository
      .createQueryBuilder('transaction')
      .leftJoin('transaction.statement', 'statement')
      .select('transaction.transactionDate', 'date')
      .addSelect('transaction.currency', 'currency')
      // A refund is not income, as on the reports.
      .addSelect(
        `SUM(CASE WHEN ${incomeSideSql('transaction')} THEN ${flowAmountSql('transaction')} ELSE 0 END)`,
        'credit',
      )
      .where('transaction.workspaceId = :workspaceId', { workspaceId }),
    'transaction',
  )
    .andWhere('transaction.transactionDate > :from', { from })
    .andWhere('transaction.transactionDate <= :to', { to })
    .andWhere('(transaction.walletId IS NULL OR transaction.walletId <> ALL(:leftOut))', {
      leftOut: [...leftOut],
    })
    // Coins that arrive land on the crypto line, whose growth is revaluation,
    // never in `kept`: counted as income they would only sink the rate. A
    // crypto row booked to an account is the cash line's, so it counts.
    .andWhere('(transaction.cryptoWalletId IS NULL OR transaction.walletId IS NOT NULL)')
    // A move between two counted accounts is not income. A move in from an
    // account left out of net worth is: the money came from outside what is
    // counted, and it raises `kept`. The other way round only lowers `kept`.
    .andWhere(
      `("transaction"."transfer_pair_id" IS NULL OR EXISTS (
        SELECT 1 FROM transactions partner
         WHERE partner.workspace_id = "transaction"."workspace_id"
           AND partner.transfer_pair_id = "transaction"."transfer_pair_id"
           AND partner.id <> "transaction"."id"
           AND partner.wallet_id = ANY(:leftOut)))`,
      { leftOut: [...leftOut] },
    )
    .groupBy('transaction.transactionDate')
    .addGroupBy('transaction.currency')
    .getRawMany<{ date: string; currency: string; credit: string }>();

  let income = 0;
  // Income left out for want of a rate leaves the income unknown, and with it the rate.
  let incomplete = false;
  for (const row of rows) {
    const credit = toNumber(row.credit);
    const own = normalizeCurrencyCode(row.currency || converter.target);
    const converted = converter.convert(credit, own, isoDate(new Date(row.date)));
    incomplete ||= wasLeftOut(converter, { amount: credit, currency: own }, converted);
    income += converted;
  }

  const rounded = incomplete ? null : roundToScale(income);
  return {
    income: rounded,
    kept,
    missing: converter.missingFrom,
    rate:
      rounded !== null && rounded > 0 && kept !== null
        ? roundToScale((kept / rounded) * 100)
        : null,
  };
}
