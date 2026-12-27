import { BadRequestException } from '@nestjs/common';
import { amountScaleOf } from '../../contracts/common/currency-minor-units';
import { AMOUNT_TOO_LARGE, fitsCurrencyMinorUnits } from '../../contracts/common/requests';
import { maxAmountFor } from '../../contracts/money/minor';
import { appError } from '../errors/app-error';

/**
 * Refuses an amount finer than its currency's minor unit (12.345 USD, 1500.5
 * JPY) rather than rounding it: the request contracts take up to three
 * decimals, and the account, bill or row the amount lands in decides what it
 * really takes (#1216). Empty values are skipped.
 */
export function assertAmountsFitCurrency(
  amounts: ReadonlyArray<number | null | undefined>,
  currency: string | null | undefined,
  field: string,
): void {
  if (amounts.some(amount => amount != null && !fitsCurrencyMinorUnits(Number(amount), currency))) {
    throw new BadRequestException({
      ...appError('REQUEST_INVALID'),
      issues: [
        `${field}: ${String(currency ?? '').toUpperCase()} takes at most ${amountScaleOf(currency)} decimal places`,
      ],
    });
  }
}

/** The amount itself, once it is known to fit its currency (see `assertAmountsFitCurrency`). */
export function fittedAmount(
  amount: number,
  currency: string | null | undefined,
  field: string,
): number {
  assertAmountsFitCurrency([amount], currency, field);
  return amount;
}

/**
 * Refuses an amount past what its currency counts exactly (`maxAmountFor`: 9 trillion in
 * hundredths, 4 trillion for KWD, 250 billion for CLF), with the request schemas' own 400 (#1725).
 * Run it before `toMinor`, where the currency is known. Empty values are skipped.
 */
export function assertAmountsWithinLimit(
  amounts: ReadonlyArray<number | string | null | undefined>,
  currency: string | null | undefined,
  field: string,
): void {
  const limit = maxAmountFor(currency);
  if (amounts.some(amount => amount != null && Math.abs(Number(amount)) > limit)) {
    throw new BadRequestException({
      ...appError('REQUEST_INVALID'),
      issues: [`${field}: ${AMOUNT_TOO_LARGE}`],
    });
  }
}
