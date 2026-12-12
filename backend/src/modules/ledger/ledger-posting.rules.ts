import { convertMinor, toMinor } from '../../common/utils/money.util';
import { isBookableRate } from './ledger-line-columns';

/**
 * Posting rules as pure functions: what a transaction or an opening balance
 * books, in minor units, with no database in sight. The service resolves the
 * accounts and the rate; these functions decide the lines.
 */

export type Side = 'debit' | 'credit';

/**
 * One leg in the currency of the operation. `amountMinor` is always positive,
 * in that currency's own minor units (fils for KWD, cents for USD, #1216).
 */
export interface Leg {
  accountId: string;
  side: Side;
  amountMinor: number;
  categoryId?: string | null;
  branchId?: string | null;
}

/** A leg with its base-currency amount, ready to become a `journal_lines` row. */
export interface BaseLine extends Leg {
  currency: string;
  /** In the minor units of the entry's base currency, which can differ from `currency`'s. */
  baseMinor: number;
  /** The rate actually applied, rounded to the column's 8 places. */
  fxRate: number;
}

export type SkipReason = 'duplicate' | 'pending' | 'unconfirmed' | 'zero_amount';

export interface TransactionFacts {
  transactionType: 'income' | 'expense';
  amount: number | string | null;
  debit: number | string | null;
  credit: number | string | null;
  taxAmount: number | string | null;
  taxReverseCharge: boolean;
  taxNotionalAmount: number | string | null;
  isDuplicate: boolean;
  /** Confirmed by the user in Review; nothing unconfirmed is booked. */
  isVerified: boolean;
  /** The bank still holds it (a card authorisation): no money has moved, even when approved. */
  isPending: boolean;
  /** The row's currency: it sets the minor unit its amounts are counted in. */
  currency: string;
  cryptoWalletId: string | null;
  categoryId: string | null;
  branchId: string | null;
}

export interface TransactionAccounts {
  /** Where the money sits: the statement's cash account, a wallet's, or CASH_UNALLOCATED. */
  cash: string;
  /** The category's income/expense account, or SUSPENSE when there is none. */
  counterpart: string;
  vatReceivable: string;
  vatPayable: string;
}

export type LegsOrSkip = { legs: Leg[] } | { skip: SkipReason };

const minorOrZero = (value: number | string | null | undefined, currency: string): number =>
  value === null || value === undefined || value === '' ? 0 : toMinor(value, currency);

/**
 * A negative amount books on the other side; a zero one is dropped. The
 * data holds no negative amounts today, but a refund entered as a negative
 * expense must still produce a valid entry rather than a CHECK violation.
 */
function normalise(legs: Leg[]): Leg[] {
  return legs
    .filter(leg => leg.amountMinor !== 0)
    .map(leg =>
      leg.amountMinor > 0
        ? leg
        : {
            ...leg,
            side: leg.side === 'debit' ? ('credit' as const) : ('debit' as const),
            amountMinor: -leg.amountMinor,
          },
    );
}

const grossMinor = (tx: TransactionFacts): number =>
  minorOrZero(tx.amount ?? tx.debit ?? tx.credit, tx.currency);

/**
 * Why a transaction is not booked at all, or null when it is. Checked before
 * any account is resolved, so a duplicate never opens a cash account.
 * Duplicates would count the money twice; an unconfirmed row does not count
 * anywhere until the user approves it, and is booked then; a pending row waits
 * for the bank to book it, approved or not.
 */
export function skipReason(tx: TransactionFacts): SkipReason | null {
  if (tx.isDuplicate) {
    return 'duplicate';
  }
  if (tx.isPending) {
    return 'pending';
  }
  if (!tx.isVerified) {
    return 'unconfirmed';
  }
  return grossMinor(tx) === 0 ? 'zero_amount' : null;
}

/**
 * The legs of one transaction.
 *
 * Tax: the stored `taxAmount` is the rounded figure, and the net leg is the
 * gross minus that — never an independently rounded net — so the entry
 * balances to the cent by construction. Reverse charge (tax zero, notional
 * set) is self-assessed on a purchase: VAT receivable and VAT payable by the
 * same amount, leaving cash and the expense untouched.
 */
export function transactionLegs(tx: TransactionFacts, accounts: TransactionAccounts): LegsOrSkip {
  const skip = skipReason(tx);
  if (skip) {
    return { skip };
  }

  const gross = grossMinor(tx);
  const tax = minorOrZero(tx.taxAmount, tx.currency);
  const net = gross - tax;
  const analytics = { categoryId: tx.categoryId, branchId: tx.branchId };

  const legs: Leg[] =
    tx.transactionType === 'expense'
      ? [
          { accountId: accounts.counterpart, side: 'debit', amountMinor: net, ...analytics },
          { accountId: accounts.vatReceivable, side: 'debit', amountMinor: tax, ...analytics },
          { accountId: accounts.cash, side: 'credit', amountMinor: gross, ...analytics },
        ]
      : [
          { accountId: accounts.cash, side: 'debit', amountMinor: gross, ...analytics },
          { accountId: accounts.counterpart, side: 'credit', amountMinor: net, ...analytics },
          { accountId: accounts.vatPayable, side: 'credit', amountMinor: tax, ...analytics },
        ];

  const notional = minorOrZero(tx.taxNotionalAmount, tx.currency);
  if (tx.transactionType === 'expense' && tx.taxReverseCharge && tax === 0 && notional !== 0) {
    legs.push(
      { accountId: accounts.vatReceivable, side: 'debit', amountMinor: notional, ...analytics },
      { accountId: accounts.vatPayable, side: 'credit', amountMinor: notional, ...analytics },
    );
  }

  return { legs: normalise(legs) };
}

/** Dr cash / Cr opening-balance equity; an overdrawn start books the other way round. */
export function openingBalanceLegs(
  balanceStart: number | string | null,
  cashAccountId: string,
  openingEquityAccountId: string,
  currency = '',
): Leg[] {
  const amount = minorOrZero(balanceStart, currency);
  return normalise([
    { accountId: cashAccountId, side: 'debit', amountMinor: amount },
    { accountId: openingEquityAccountId, side: 'credit', amountMinor: amount },
  ]);
}

const signed = (side: Side, amount: number): number => (side === 'debit' ? amount : -amount);

/**
 * Converts single-currency legs to base currency.
 *
 * Each leg is converted and rounded on its own, which can leave the base
 * amounts a cent or two apart even though the document amounts balance. The
 * difference goes to the largest line of the side split into several legs,
 * where it distorts least. The database refuses an unbalanced entry anyway;
 * this makes sure we never offer one.
 */
export function toBaseLines(
  legs: Leg[],
  currency: string,
  baseCurrency: string,
  rate: number,
): BaseLine[] {
  const docImbalance = legs.reduce((sum, leg) => sum + signed(leg.side, leg.amountMinor), 0);
  if (legs.length < 2 || docImbalance !== 0) {
    throw new Error(
      `Refusing to convert an unbalanced set of legs (off by ${docImbalance} minor units)`,
    );
  }

  const sameCurrency = currency === baseCurrency;
  const fxRate = sameCurrency ? 1 : rate;
  if (!isBookableRate(fxRate)) {
    throw new Error(`Invalid exchange rate ${rate} for ${currency}->${baseCurrency}`);
  }

  const lines: BaseLine[] = legs.map(leg => ({
    ...leg,
    currency,
    fxRate,
    baseMinor: sameCurrency
      ? leg.amountMinor
      : convertMinor(leg.amountMinor, currency, baseCurrency, fxRate),
  }));

  const baseImbalance = lines.reduce((sum, line) => sum + signed(line.side, line.baseMinor), 0);
  if (baseImbalance !== 0) {
    // The side split into several legs absorbs it (expense + VAT against one
    // cash leg), so the cash leg keeps the exact conversion of the money moved.
    const debits = lines.filter(line => line.side === 'debit');
    const credits = lines.filter(line => line.side === 'credit');
    const splitSide = debits.length >= credits.length ? debits : credits;
    const largest = splitSide.reduce((max, line) => (line.baseMinor > max.baseMinor ? line : max));
    largest.baseMinor += largest.side === 'debit' ? -baseImbalance : baseImbalance;
    if (largest.baseMinor < 0) {
      throw new Error(`Rounding correction of ${baseImbalance} exceeds the largest line`);
    }
  }

  return lines;
}

/** The same lines with sides swapped: a reversal cancels its original exactly. */
export function reversedLines(lines: BaseLine[]): BaseLine[] {
  return lines.map(line => ({ ...line, side: line.side === 'debit' ? 'credit' : 'debit' }));
}

export { fromLineColumns, toLineColumns } from './ledger-line-columns';

/**
 * Whether two line sets book the same thing, in any order. Lets re-posting an
 * unchanged transaction be a no-op instead of a reversal pair.
 */
export function sameLines(a: BaseLine[], b: BaseLine[]): boolean {
  const key = (line: BaseLine) =>
    [
      line.accountId,
      line.side,
      line.amountMinor,
      line.currency,
      line.baseMinor,
      // Eight decimals, as lines booked before the column held twelve were stored: any rate
      // change that matters already shows in `baseMinor`, so an old line is not re-booked.
      line.fxRate.toFixed(8),
      line.categoryId ?? '',
      line.branchId ?? '',
    ].join('|');
  const left = a.map(key).sort();
  const right = b.map(key).sort();
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

/** A manual line as entered: any currency, amount in minor units. */
export interface ManualLeg extends Leg {
  currency: string;
}

/**
 * Base amounts for a manual entry. Single-currency lines that balance get the
 * same treatment as a transaction (rounding residue absorbed, so a USD entry
 * that balances in USD balances in base too). Mixed currencies are converted
 * line by line and may well not balance: an exchange between two cash
 * accounts rarely happens at the reference rate, and the difference is
 * something the user books explicitly (FX gain or loss), not something we hide.
 */
export function manualBaseLines(
  legs: ManualLeg[],
  baseCurrency: string,
  rateOf: (currency: string) => number,
): BaseLine[] {
  const currencies = new Set(legs.map(leg => leg.currency));
  const docBalanced = legs.reduce((sum, leg) => sum + signed(leg.side, leg.amountMinor), 0) === 0;
  if (currencies.size === 1 && legs.length >= 2 && docBalanced) {
    const [currency] = currencies;
    return toBaseLines(legs, currency, baseCurrency, rateOf(currency) ?? Number.NaN);
  }

  return legs.map(leg => {
    const sameCurrency = leg.currency === baseCurrency;
    const rate = sameCurrency ? 1 : rateOf(leg.currency);
    const fxRate = typeof rate === 'number' ? rate : Number.NaN;
    if (!isBookableRate(fxRate)) {
      throw new Error(`Invalid exchange rate for ${leg.currency}->${baseCurrency}`);
    }
    return {
      ...leg,
      fxRate,
      baseMinor: sameCurrency
        ? leg.amountMinor
        : convertMinor(leg.amountMinor, leg.currency, baseCurrency, fxRate),
    };
  });
}

/** Base debits minus base credits, in minor units. Zero means the entry can be posted. */
export function baseDifference(lines: BaseLine[]): number {
  return lines.reduce((sum, line) => sum + signed(line.side, line.baseMinor), 0);
}

/** What a foreign-currency balance holds on the revaluation day, from its booked lines. */
export interface ForeignBalance {
  accountId: string;
  currency: string;
  /** Debits minus credits in the balance's own currency. */
  docMinor: number;
  /** Debits minus credits in the base currency, at the rates it was booked at. */
  baseMinor: number;
}

/**
 * Lines that bring foreign-currency balances to their value at `rateOf` —
 * one base-only line per balance that moved, against FX gain or FX loss.
 *
 * One formula serves assets and liabilities alike: a liability's balance is
 * negative, so a stronger foreign currency makes it more negative, and the
 * base-only credit that follows lands on FX loss as it should. Revaluations
 * are cumulative: each adjusts to the rate of its own day whatever the last
 * one booked, so none needs reversing the next morning.
 */
export function revaluationLines(
  balances: ForeignBalance[],
  rateOf: (currency: string) => number,
  baseCurrency: string,
  accounts: { fxGain: string; fxLoss: string },
): BaseLine[] {
  const lines: BaseLine[] = [];
  let gainMinor = 0;
  let lossMinor = 0;
  for (const balance of balances) {
    const fxRate = rateOf(balance.currency);
    if (!isBookableRate(fxRate)) {
      throw new Error(`Invalid exchange rate for ${balance.currency}->${baseCurrency}`);
    }
    const delta =
      convertMinor(balance.docMinor, balance.currency, baseCurrency, fxRate) - balance.baseMinor;
    if (delta === 0) {
      continue;
    }
    lines.push({
      accountId: balance.accountId,
      side: delta > 0 ? 'debit' : 'credit',
      amountMinor: 0,
      currency: balance.currency,
      baseMinor: Math.abs(delta),
      fxRate,
    });
    if (delta > 0) {
      gainMinor += delta;
    } else {
      lossMinor -= delta;
    }
  }
  const counter = (accountId: string, side: Side, amountMinor: number): BaseLine => ({
    accountId,
    side,
    amountMinor,
    currency: baseCurrency,
    baseMinor: amountMinor,
    fxRate: 1,
  });
  if (gainMinor > 0) {
    lines.push(counter(accounts.fxGain, 'credit', gainMinor));
  }
  if (lossMinor > 0) {
    lines.push(counter(accounts.fxLoss, 'debit', lossMinor));
  }
  return lines;
}
