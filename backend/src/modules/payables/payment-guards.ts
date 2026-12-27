import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { assertAmountsWithinLimit } from '../../common/utils/currency-amount-fit.util';
import { roundToScale } from '../../common/utils/money.util';
import { amountScaleOf } from '../../contracts/common/currency-minor-units';
import type { Payable } from '../../entities/payable.entity';
import { PayablePayment } from '../../entities/payable-payment.entity';
import { halfUnit, roundFor } from './payable-money';

/**
 * A payment recorded on a bill: more than zero, with a fee below it (some
 * money must arrive), and no more than is still outstanding.
 */
export function assertPaymentFits(
  amount: number,
  fee: number,
  outstanding: number,
  currency?: string | null,
): void {
  // Even against a bill stored past the limit: the payment becomes a row tax counts (#1725).
  assertAmountsWithinLimit([amount], currency, 'amount');
  assertAmountsWithinLimit([fee], currency, 'feeAmount');
  if (amount <= 0) {
    throw new BadRequestException(appError('PAYABLE_PAYMENT_NOT_POSITIVE'));
  }
  if (fee >= amount) {
    throw new BadRequestException(appError('PAYABLE_FEE_NOT_BELOW_PAYMENT'));
  }
  if (amount > outstanding + halfUnit(currency)) {
    throw new BadRequestException(
      appError('PAYABLE_PAYMENT_EXCEEDS_OUTSTANDING', {
        outstanding: outstanding.toFixed(amountScaleOf(currency)),
      }),
    );
  }
}

/** Money taken for a bill needs something still owed on it. */
export function assertSomethingOwed(outstanding: number, currency?: string | null): void {
  if (outstanding <= halfUnit(currency)) {
    throw new BadRequestException(
      appError('PAYABLE_PAYMENT_EXCEEDS_OUTSTANDING', { outstanding: '0.00' }),
    );
  }
}

/**
 * The row is locked while it is read, so two payments landing on it at once cannot both fit.
 * A row may pay several bills, but not more than its own amount, in the bill's currency.
 * A row in another currency is refused, unless `skipOtherCurrency`: a payment that points at
 * such a row has no honest comparison, and is let through as it always was.
 */
export async function assertRowHasRoomFor(
  manager: EntityManager,
  payable: Payable,
  transactionId: string,
  amount: number,
  skipOtherCurrency = false,
): Promise<void> {
  const [row]: Array<{ currency: string; total: string; used: string }> = await manager.query(
    `SELECT t.currency,
            GREATEST(ABS(COALESCE(t.amount, 0)), COALESCE(t.debit, 0), COALESCE(t.credit, 0)) AS total,
            COALESCE((SELECT SUM(pp.amount - pp.fee_amount) FROM payable_payments pp
                      WHERE pp.transaction_id = t.id), 0) AS used
       FROM transactions t WHERE t.id = $1 AND t.workspace_id = $2
      FOR NO KEY UPDATE OF t`,
    [transactionId, payable.workspaceId],
  );
  if (row && skipOtherCurrency && row.currency.toUpperCase() !== payable.currency.toUpperCase()) {
    return;
  }
  if (!row || row.currency.toUpperCase() !== payable.currency.toUpperCase()) {
    throw new BadRequestException(appError('PAYABLE_BOOK_NEEDS_SOURCE'));
  }
  if (
    roundToScale(Number(row.total) - Number(row.used), row.currency) <
    roundToScale(amount, row.currency)
  ) {
    throw new BadRequestException(appError('PAYABLE_PAYMENT_SHORT'));
  }
}

/**
 * A payment that points at a bank row must fit what the row has left. A retried request meets its
 * own payment, which `recordPayment` answers once, so a row the bill already has a payment on is
 * not checked again.
 */
export async function assertLinkedPaymentFits(
  manager: EntityManager,
  payable: Payable,
  dto: { linkedTransactionId?: string | null; feeAmount?: number | string | null },
  amount: number,
): Promise<void> {
  const transactionId = dto.linkedTransactionId;
  if (!transactionId) {
    return;
  }
  const alreadyOnBill = await manager.getRepository(PayablePayment).existsBy({
    payableId: payable.id,
    transactionId,
    workspaceId: payable.workspaceId,
  });
  if (!alreadyOnBill) {
    // What reached the row: the payment less the processor's fee, as bookPayment checks it.
    const net = roundFor(payable, amount - Number(dto.feeAmount ?? 0));
    await assertRowHasRoomFor(manager, payable, transactionId, net, true);
  }
}
