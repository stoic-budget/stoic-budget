import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import { appError } from '../../common/errors/app-error';
import { exceedsAmountLimit } from '../../common/utils/currency-amount-fit.util';
import { storedDecimal } from '../../common/utils/money.util';
import type { SmsSkipReason } from '../../contracts';
import {
  BankName,
  FileType,
  type Statement,
  StatementStatus,
} from '../../entities/statement.entity';
import { type Transaction, TransactionType } from '../../entities/transaction.entity';
import { isSkippedSms, type ParsedSms, parseBankSms } from '../parsing/helpers/bank-sms.helper';
import { withoutPrivateFigures } from '../parsing/helpers/bank-sms-privacy.helper';
import { pickWalletByCardTail } from '../wallets/wallet-account-match';

/** `parsingDetails.detectedBy` of a statement made from a bank's text message. */
export const SMS_DETECTOR = 'sms';

/**
 * A statement whose file can be read again: not a message's, whose file holds
 * what was read from it, not the message (read as a CSV, the direction, the
 * payee and the message would be lost).
 */
export function rereadable<S extends Pick<Statement, 'parsingDetails'>>(statement: S): S {
  if (statement.parsingDetails?.detectedBy === SMS_DETECTOR) {
    throw new BadRequestException(appError('STATEMENT_SMS_NOT_REREAD'));
  }
  // Its file is a placeholder row with no direction: read again it would turn into an expense.
  if (statement.parsingDetails?.importPreview?.direction === 'in') {
    throw new BadRequestException(appError('STATEMENT_MANUAL_IN_NOT_REREAD'));
  }
  return statement;
}

/** Where the message came in; kept on the statement for Review and the audit trail. */
export type SmsChannel = 'paste' | 'share' | 'telegram' | 'webhook';

/** A message with every word it was sent with: the direction is settled, the currency and account found. */
export interface SmsBooking {
  sms: ParsedSms & { direction: 'debit' | 'credit'; currency: string };
  message: string;
  channel: SmsChannel;
  walletId: string | null;
}

type Account = { id: string; accountNumber: string | null; currency: string; isActive: boolean };

/**
 * A message read and settled: which way, in what currency, on which account.
 * A message pasted or shared on purpose is a payment unless it says money came
 * in; one forwarded by a machine must say which way it went.
 */
export function bookingOf(
  message: string,
  input: {
    channel: SmsChannel;
    received: Date;
    accounts: Account[];
    chosen: Account | null | undefined;
    workspaceCurrency: string;
  },
): SmsBooking | { reason: SmsSkipReason } {
  const reading = parseBankSms(message, input.received);
  if (isSkippedSms(reading)) {
    return { reason: reading.ignored };
  }
  const direction = reading.direction ?? (input.channel === 'webhook' ? null : 'debit');
  if (!direction) {
    return { reason: 'no_direction' };
  }
  const account =
    input.chosen ?? pickWalletByCardTail(input.accounts, reading.cardTail, reading.currency);
  const currency = (reading.currency ?? account?.currency ?? input.workspaceCurrency).toUpperCase();
  if (account && account.currency.toUpperCase() !== currency) {
    return { reason: 'wallet_currency' };
  }
  // Past what its currency is counted exactly in (#1725): a misread figure, never booked.
  if (exceedsAmountLimit(reading.amount, currency)) {
    return { reason: 'too_large' };
  }
  return {
    sms: { ...reading, direction, currency },
    message,
    channel: input.channel,
    walletId: account?.id ?? null,
  };
}

/**
 * One message on one day is one booking, whatever the spaces: the same text
 * pasted twice, or forwarded once and pasted once, is the same payment. A
 * message that prints no date ("USD 4.50 at Example Cafe") sent again another
 * day is another payment.
 */
export function smsHash(workspaceId: string, message: string, day: string): string {
  const text = message.replace(/\s+/g, ' ').trim();
  return createHash('sha256').update(`${workspaceId}\n${day}\n${text}`).digest('hex');
}

const csvValue = (value: string) =>
  /[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;

/** The statement's file: what was read from the message, not the message itself. */
export function smsFile({ sms }: SmsBooking): Buffer {
  const row = [
    sms.date,
    csvValue(sms.merchant ?? ''),
    sms.direction,
    storedDecimal(sms.amount, sms.currency),
    sms.currency,
  ];
  return Buffer.from(['date,merchant,direction,amount,currency', row.join(',')].join('\n'), 'utf8');
}

/** The one-row statement a message is stored as, like a manual expense. */
export function smsStatement(
  booking: SmsBooking,
  file: { name: string; path: string; data: Buffer; hash: string },
  ids: { userId: string; workspaceId: string },
): Partial<Statement> {
  const { sms, channel, walletId } = booking;
  const debit = sms.direction === 'debit' ? sms.amount : 0;
  const date = new Date(sms.date);
  return {
    ...ids,
    fileName: file.name,
    filePath: file.path,
    fileType: FileType.CSV,
    fileSize: file.data.length,
    fileHash: file.hash,
    bankName: BankName.OTHER,
    status: StatementStatus.COMPLETED,
    processedAt: new Date(),
    statementDateFrom: date,
    statementDateTo: date,
    totalTransactions: 1,
    totalDebit: debit,
    totalCredit: sms.amount - debit,
    currency: sms.currency,
    walletId,
    parsingDetails: {
      detectedBy: SMS_DETECTOR,
      parserUsed: SMS_DETECTOR,
      parserVersion: '1',
      transactionsFound: 1,
      transactionsCreated: 1,
      metadataExtracted: { dateFrom: sms.date, dateTo: sms.date, currency: sms.currency },
      importPreview: { source: SMS_DETECTOR, channel, merchant: sms.merchant },
    },
  };
}

/**
 * The row, unconfirmed so it waits in Review. The message is its purpose,
 * what the person checks the row against, with the balance, the limit and any
 * code hidden: every member who sees the row, an export and a backup see it.
 */
export function smsRow(booking: SmsBooking, workspaceId: string): Partial<Transaction> {
  const { sms, message } = booking;
  const debit = sms.direction === 'debit';
  return {
    workspaceId,
    transactionDate: new Date(sms.date),
    counterpartyName: sms.merchant ?? '',
    paymentPurpose: withoutPrivateFigures(message),
    debit: debit ? sms.amount : null,
    credit: debit ? null : sms.amount,
    amount: sms.amount,
    currency: sms.currency,
    transactionType: debit ? TransactionType.EXPENSE : TransactionType.INCOME,
    walletId: booking.walletId,
    isVerified: false,
  };
}
