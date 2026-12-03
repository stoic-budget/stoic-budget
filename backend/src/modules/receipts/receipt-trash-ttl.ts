import { Logger } from '@nestjs/common';

const MS_PER_DAY = 1000 * 60 * 60 * 24;
const DEFAULT_TRASH_TTL_DAYS = 30;
/**
 * A restore puts the expense back by undoing its audit events, which are kept a
 * year (`AUDIT_RETENTION_YEARS`). A receipt is therefore purged at the latest a
 * few days before that, however many days `STORAGE_TRASH_TTL_DAYS` asks for:
 * past it, a restore would bring the receipt back without its expense.
 */
export const MAX_RECEIPT_TRASH_DAYS = 360;

const logger = new Logger('ReceiptTrashTtl');
let warned = false;

/** Days a receipt stays in the trash: `STORAGE_TRASH_TTL_DAYS` (30 by default), at most `MAX_RECEIPT_TRASH_DAYS`. */
export function receiptTrashTtlDays(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.STORAGE_TRASH_TTL_DAYS;
  const parsed = raw ? Number.parseInt(raw, 10) : DEFAULT_TRASH_TTL_DAYS;
  const days = Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_TRASH_TTL_DAYS;
  if (days > MAX_RECEIPT_TRASH_DAYS) {
    if (!warned) {
      warned = true;
      logger.warn(
        `STORAGE_TRASH_TTL_DAYS=${days} is more than audit events are kept: receipts are purged after ${MAX_RECEIPT_TRASH_DAYS} days.`,
      );
    }
    return MAX_RECEIPT_TRASH_DAYS;
  }
  return days;
}

/** When a receipt trashed at `deletedAt` is purged. */
export function receiptPurgeDate(deletedAt: Date, ttlDays: number = receiptTrashTtlDays()): Date {
  return new Date(deletedAt.getTime() + ttlDays * MS_PER_DAY);
}
