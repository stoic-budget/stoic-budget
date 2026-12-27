import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { assertNoTaxLockedTransactions } from '../../common/utils/tax-lock.util';
import { clockToday } from '../../common/utils/workspace-clock.util';
import type { MarkPayablePaidBody } from '../../contracts';
import { parseDay } from '../../contracts/money/day';
import { Category } from '../../entities/category.entity';
import { type Payable, PayableDirection } from '../../entities/payable.entity';
import { PayablePayment } from '../../entities/payable-payment.entity';
import {
  Transaction,
  TransactionType,
  TransferPairSource,
} from '../../entities/transaction.entity';
import { Wallet } from '../../entities/wallet.entity';
import { transactionCreatedEvent } from '../notifications/events/notification-events';
import { assertRepaymentLinkKept } from '../transactions/helpers/edited-amounts';
import { flagBankCopy } from './bank-copy';
import { outstandingOf, round2 } from './payable-money';

type CashPayload = Pick<MarkPayablePaidBody, 'paidOn' | 'categoryId'> & {
  /** What reached or left the account, in its own currency, when that is not the bill's. */
  walletAmount?: number | string | null;
};

/**
 * Records a payment made in cash or from a wallet as a new transaction of
 * that wallet, and returns its id. A loan's bill paid from a wallet is money
 * moved into the loan account: the payment becomes a transfer whose other leg
 * lands there, so the debt falls and nothing counts as spending. Paid in hand
 * (cash at the bank), only that leg is booked: the money came from no account.
 */
export async function recordCashPayment(
  manager: EntityManager,
  payable: Payable,
  /** Null: cash handed over in person and kept in no wallet. */
  walletId: string | null,
  payload: CashPayload,
  /** What was handed over now; the whole bill when not said otherwise. */
  paidAmount: number | undefined,
  queueEvent: (name: string, payload: unknown) => void,
): Promise<string> {
  const workspaceId = payable.workspaceId;
  const wallet = walletId ? await walletOf(manager, workspaceId, walletId) : null;
  const loan = payable.loanWalletId ? await loanAccountOf(manager, payable) : null;
  if (loan && wallet?.id === loan.id) {
    // From the loan to itself: the debt would not move, yet the bill would read paid.
    throw new BadRequestException(appError('PAYABLE_LOAN_PAID_FROM_ITSELF'));
  }
  // A loan's payment is a transfer into the loan account: one currency on both legs.
  const foreign = foreignAmountOf(payable, wallet, loan ? null : payload.walletAmount);
  const currency = (
    foreign === null ? payable.currency : (wallet as Wallet).currency
  ).toUpperCase();
  if (payload.categoryId && !loan) {
    const category = await manager.getRepository(Category).exists({
      where: { id: payload.categoryId, workspaceId },
    });
    if (!category) {
      throw new BadRequestException(appError('PAYABLE_CATEGORY_NOT_FOUND'));
    }
  }

  // Not said: the workspace's own day, as the paid-on a person would have typed.
  const paidOn = payload.paidOn
    ? new Date(payload.paidOn)
    : parseDay(await clockToday({ manager }, workspaceId));
  const isIncome = payable.direction === PayableDirection.RECEIVABLE;
  // All still owed when not said: part may be paid already.
  const amount = foreign ?? round2(paidAmount ?? outstandingOf(payable), payable.currency);
  const transactions = manager.getRepository(Transaction);
  if (loan && !wallet) {
    // Cash paid in at the bank: money from no account of the person's reaches the loan.
    const leg = await intoLoanAccount(manager, loan, {
      workspaceId,
      date: paidOn,
      counterpartyName: payable.vendor,
      paymentPurpose: payable.comment || payable.vendor,
      amount,
      currency,
      transferPairId: null,
    });
    queueEvent('transaction.created', transactionCreatedEvent(leg, 'payment'));
    return leg.id;
  }
  const transaction = await transactions.save(
    transactions.create({
      workspaceId,
      statementId: null,
      walletId: wallet?.id ?? null,
      transactionDate: paidOn,
      counterpartyName: payable.vendor,
      paymentPurpose: payable.comment || payable.vendor,
      amount,
      debit: isIncome ? null : amount,
      credit: isIncome ? amount : null,
      currency,
      transactionType: isIncome ? TransactionType.INCOME : TransactionType.EXPENSE,
      // Money between the owner's own accounts has no spending category.
      categoryId: loan ? null : (payload.categoryId ?? null),
      // The user recorded this payment by hand.
      isVerified: true,
    }),
  );
  queueEvent('transaction.created', transactionCreatedEvent(transaction, 'payment'));
  // An account in another currency offers no bank row to link: one already there is found here.
  if (foreign !== null) {
    await flagBankCopy(manager, workspaceId, transaction.id);
  }
  if (loan) {
    await pairWithLoanAccount(manager, transaction, loan);
  }
  return transaction.id;
}

async function walletOf(manager: EntityManager, workspaceId: string, id: string): Promise<Wallet> {
  const wallet = await manager.getRepository(Wallet).findOne({
    where: { id, workspaceId },
    select: { id: true, currency: true },
  });
  if (!wallet) {
    throw new BadRequestException(appError('PAYABLE_WALLET_NOT_FOUND'));
  }
  return wallet;
}

/**
 * The amount booked on an account kept in another currency than the bill (the bank converted the
 * money), or null when the currencies are the same. Without that amount it is refused: the app
 * does not guess what the bank gave.
 */
function foreignAmountOf(
  payable: Payable,
  wallet: Pick<Wallet, 'currency'> | null,
  walletAmount: number | string | null | undefined,
): number | null {
  const currency = payable.currency.toUpperCase();
  const walletCurrency = wallet?.currency.toUpperCase() ?? currency;
  if (walletCurrency === currency) return null;
  const amount = round2(Number(walletAmount ?? 0), walletCurrency);
  if (!(amount > 0)) {
    throw new BadRequestException(
      appError('PAYABLE_WALLET_CURRENCY_MISMATCH', { walletCurrency, currency }),
    );
  }
  return amount;
}

/**
 * Changes the account of a payment the app recorded itself: the same transaction, moved. Its
 * category, tags and notes stay. Refused for a row that is no longer only that (split, paired as a
 * transfer, a bank row, a loan's), and for one on a filed tax return.
 */
export async function moveCashPayment(
  manager: EntityManager,
  payable: Payable,
  payment: PayablePayment,
  walletId: string | null,
  walletAmount: number | string | null | undefined,
): Promise<{ before: Partial<Transaction>; after: Transaction }> {
  const { workspaceId } = payable;
  const rows = manager.getRepository(Transaction);
  const row = await rows.findOne({
    where: { workspaceId, id: payment.transactionId as string },
    lock: { mode: 'pessimistic_write' },
  });
  // Asked for the account it is already on, with no new amount: nothing to change.
  const movable =
    payment.ownTransaction &&
    !payable.loanWalletId &&
    row &&
    (row.walletId !== walletId || Number(walletAmount) > 0) &&
    !(row.statementId || row.splitGroupId || row.transferPairId) &&
    !(await paysAnotherBill(manager, payable, row.id));
  if (!movable) {
    throw new ConflictException(appError('PAYABLE_ALREADY_LINKED'));
  }
  await assertNoTaxLockedTransactions(rows, { workspaceId, id: row.id });
  const wallet = walletId ? await walletOf(manager, workspaceId, walletId) : null;
  const currency = (wallet?.currency ?? payable.currency).toUpperCase();
  const toBillCurrency = currency === payable.currency.toUpperCase();
  const before = { ...row };
  row.walletId = walletId;
  // What is booked stands, a corrected amount too, unless the currency changes or a new one is given.
  if (row.currency.toUpperCase() !== currency || (!toBillCurrency && Number(walletAmount) > 0)) {
    const amount = toBillCurrency
      ? round2(Number(payment.amount) - Number(payment.feeAmount ?? 0), payable.currency)
      : (foreignAmountOf(payable, wallet, walletAmount) as number);
    const isIncome = payable.direction === PayableDirection.RECEIVABLE;
    Object.assign(row, {
      currency,
      amount,
      debit: isIncome ? null : amount,
      credit: isIncome ? amount : null,
    });
  }
  // Money paid back and linked to either side keeps its amount, as on any edit of the row.
  await assertRepaymentLinkKept(manager, before, row);
  // `save`, not `update`: the tax of the row is worked out again by its subscriber.
  await rows.save(row);
  return { before, after: row };
}

/** Another bill stands on the row too: its money is not this payment's alone to move. */
async function paysAnotherBill(
  manager: EntityManager,
  payable: Payable,
  transactionId: string,
): Promise<boolean> {
  const [{ shared }]: Array<{ shared: boolean }> = await manager.query(
    `SELECT EXISTS (SELECT 1 FROM "payable_payments"
                     WHERE "workspace_id" = $1 AND "transaction_id" = $2 AND "payable_id" <> $3)
         OR EXISTS (SELECT 1 FROM "payables"
                     WHERE "workspace_id" = $1 AND "linked_transaction_id" = $2 AND "id" <> $3
                       AND "deleted_at" IS NULL) AS "shared"`,
    [payable.workspaceId, transactionId, payable.id],
  );
  return shared;
}

/** The loan account of the bill, in its workspace and currency. */
async function loanAccountOf(
  manager: EntityManager,
  payable: Payable,
): Promise<Pick<Wallet, 'id' | 'ownerMemberId'>> {
  const loan = await manager.getRepository(Wallet).findOne({
    where: { id: payable.loanWalletId as string, workspaceId: payable.workspaceId },
    select: { id: true, currency: true, ownerMemberId: true },
  });
  if (!loan || loan.currency.toUpperCase() !== payable.currency.toUpperCase()) {
    throw new BadRequestException(appError('PAYABLE_WALLET_NOT_FOUND'));
  }
  return loan;
}

interface LoanLeg {
  workspaceId: string;
  date: Date;
  counterpartyName: string;
  paymentPurpose: string;
  amount: number;
  currency: string;
  transferPairId: string | null;
}

/** The payment as it reaches the loan account: an incoming row there, confirmed. */
function intoLoanAccount(
  manager: EntityManager,
  loan: Pick<Wallet, 'id' | 'ownerMemberId'>,
  leg: LoanLeg,
): Promise<Transaction> {
  const transactions = manager.getRepository(Transaction);
  return transactions.save(
    transactions.create({
      workspaceId: leg.workspaceId,
      statementId: null,
      walletId: loan.id,
      ownerMemberId: loan.ownerMemberId,
      transactionDate: leg.date,
      counterpartyName: leg.counterpartyName,
      paymentPurpose: leg.paymentPurpose,
      amount: leg.amount,
      debit: null,
      credit: leg.amount,
      currency: leg.currency,
      transactionType: TransactionType.INCOME,
      isVerified: true,
      transferPairId: leg.transferPairId,
      transferPairSource: leg.transferPairId ? TransferPairSource.MANUAL : null,
    }),
  );
}

/** The other leg of a payment from a wallet, on the loan account, and the pair that joins them. */
async function pairWithLoanAccount(
  manager: EntityManager,
  payment: Transaction,
  loan: Pick<Wallet, 'id' | 'ownerMemberId'>,
): Promise<void> {
  const transferPairId = randomUUID();
  await intoLoanAccount(manager, loan, {
    workspaceId: payment.workspaceId,
    date: payment.transactionDate,
    counterpartyName: payment.counterpartyName,
    paymentPurpose: payment.paymentPurpose,
    amount: Number(payment.amount),
    currency: payment.currency,
    transferPairId,
  });
  await manager
    .getRepository(Transaction)
    .update(
      { id: payment.id, workspaceId: payment.workspaceId },
      { transferPairId, transferPairSource: TransferPairSource.MANUAL },
    );
}

/**
 * Takes one payment off its bill. On a loan's bill the rows it stood on (the
 * transfer the app booked, or a bank row) are refused for that bill, as "not
 * this payment" does, so the matcher does not settle it with them again.
 */
export async function deletePayment(
  manager: EntityManager,
  payment: Pick<PayablePayment, 'id' | 'payableId' | 'workspaceId' | 'transactionId'>,
): Promise<void> {
  await manager.getRepository(PayablePayment).delete({ id: payment.id });
  if (!payment.transactionId) return;
  await manager.query(
    `INSERT INTO "payable_match_rejections" ("workspace_id", "payable_id", "transaction_id")
     SELECT t."workspace_id", p."id", t."id"
       FROM "payables" p
       JOIN "transactions" t ON t."workspace_id" = p."workspace_id"
      WHERE p."id" = $2 AND p."workspace_id" = $1 AND p."loan_wallet_id" IS NOT NULL
        AND (t."id" = $3 OR t."transfer_pair_id" = (
              SELECT "transfer_pair_id" FROM "transactions"
               WHERE "id" = $3 AND "workspace_id" = $1 AND "transfer_pair_id" IS NOT NULL))
     ON CONFLICT DO NOTHING`,
    [payment.workspaceId, payment.payableId, payment.transactionId],
  );
}
