import { BadRequestException } from '@nestjs/common';
import { amountScaleOf } from '../../contracts/common/currency-minor-units';
import { fitsCurrencyMinorUnits } from '../../contracts/common/requests';
import { AMOUNT_TOO_LARGE, maxAmountFor, toMinor } from '../../contracts/money/minor';
import { appError } from '../errors/app-error';

/**
 * Refuses an amount finer than its currency's minor unit (12.345 USD, 1500.5
 * JPY) rather than rounding it: the request contracts take up to three
 * decimals (four for a statement row), and the account, bill or row the amount
 * lands in decides what it really takes (#1216). Empty values are skipped.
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

/** Whether an amount is past what its currency is counted exactly in (`maxAmountFor`, #1725). */
export const exceedsAmountLimit = (
  amount: number | string | null | undefined,
  currency: string | null | undefined,
): boolean => amount != null && Math.abs(Number(amount)) > maxAmountFor(currency);

/**
 * Refuses an amount past what its currency counts exactly (`maxAmountFor`: 9 trillion in
 * hundredths, 999,999,999,999.999 KWD, 99,999,999,999.9999 CLF), #1725. The 400 names the field,
 * the currency and the limit (`AMOUNT_TOO_LARGE`), and keeps the schemas' `issues` line. Run it
 * before `toMinor`, where the currency is known. Empty values are skipped.
 */
export function assertAmountsWithinLimit(
  amounts: ReadonlyArray<number | string | null | undefined>,
  currency: string | null | undefined,
  field: string,
): void {
  if (amounts.some(amount => exceedsAmountLimit(amount, currency))) {
    const code = (currency ?? '').toUpperCase();
    throw new BadRequestException({
      ...appError('AMOUNT_TOO_LARGE', { field, currency: code, max: String(maxAmountFor(code)) }),
      issues: [`${field}: ${AMOUNT_TOO_LARGE}`],
    });
  }
}

/** `toMinor`, after `assertAmountsWithinLimit`: the minor units, or the named 400 (#1725). */
export function minorWithinLimit(amount: number | string, currency: string, field: string): number {
  assertAmountsWithinLimit([amount], currency, field);
  return toMinor(amount, currency);
}
