import { exceedsAmountLimit } from '../../../common/utils/currency-amount-fit.util';
import { clockToday } from '../../../common/utils/workspace-clock.util';
import { formatDay } from '../../../contracts/money/day';
import {
  Payable,
  PayableDirection,
  PayableSource,
  PayableStatus,
} from '../../../entities/payable.entity';
import { reopenedStatusOf } from '../../payables/payable-money';
import {
  currencyProblemRow,
  detectDateOrder,
  nameKey,
  normalizeCurrencyCode,
  parseImportBoolean,
  parseImportDate,
  parseImportNumber,
} from '../helpers/import-values';
import { resolveWording } from '../money-wording';
import type { ImportContext, ImportTarget, RowResult } from './target.types';

/** Same vendor, amount and due date already present → skipped, never duplicated. */
export class PayablesTarget implements ImportTarget {
  readonly kind = 'payables' as const;

  async run(rows: string[][], ctx: ImportContext, dryRun: boolean): Promise<RowResult[]> {
    const repo = ctx.manager.getRepository(Payable);
    const today = await clockToday(repo, ctx.workspaceId);
    const existing = await repo.find({
      where: { workspaceId: ctx.workspaceId },
      select: {
        vendor: true,
        amount: true,
        dueDate: true,
      },
      withDeleted: false,
    });
    const seen = new Set(
      existing.map(item => this.key(item.vendor, Number(item.amount), item.dueDate)),
    );
    // One date that reads only one way (`01/15/2026`) settles the column's order.
    const order = detectDateOrder(rows.map(row => ctx.cell(row, 'dueDate')));
    const results: RowResult[] = [];
    for (const [index, row] of rows.entries()) {
      const vendor = ctx.cell(row, 'vendor').trim();
      const {
        value,
        currency: cellCurrency,
        problem,
      } = parseImportNumber(ctx.cell(row, 'amount'), ctx.currency, ctx.cell(row, 'currency'));
      if (!vendor) {
        results.push({ index, status: 'error', reason: 'vendor' });
        continue;
      }
      if (value === null || value === 0) {
        results.push({ index, status: 'error', reason: 'amount' });
        continue;
      }
      if (problem) {
        results.push(currencyProblemRow(index, problem));
        continue;
      }
      const dueDate = parseImportDate(ctx.cell(row, 'dueDate'), order);
      const amount = Math.abs(value);
      const currency =
        normalizeCurrencyCode(ctx.cell(row, 'currency')) ?? cellCurrency ?? ctx.currency;
      // Named on its row, in the dry run as in the import: the bill would be refused on save (#1725).
      if (exceedsAmountLimit(amount, currency)) {
        results.push({ index, status: 'error', reason: 'amount_too_large' });
        continue;
      }
      const key = this.key(vendor, amount, dueDate);
      if (seen.has(key)) {
        results.push({ index, status: 'skipped', reason: 'duplicate' });
        continue;
      }
      seen.add(key);
      if (dryRun) {
        results.push({ index, status: 'created' });
        continue;
      }
      // Imported as overdue but not past its day (or undated): to pay, as every page reads it (#1753).
      const status = reopenedStatusOf(
        {
          status:
            (resolveWording('status', ctx.cell(row, 'status')) as PayableStatus | null) ??
            PayableStatus.TO_PAY,
          dueDate: dueDate ? new Date(dueDate) : null,
          paidAmount: 0,
        },
        today,
      );
      const direction =
        (resolveWording('direction', ctx.cell(row, 'direction')) as PayableDirection | null) ??
        (value < 0 ? PayableDirection.PAYABLE : PayableDirection.PAYABLE);
      const saved = await repo.save(
        repo.create({
          workspaceId: ctx.workspaceId,
          createdById: ctx.userId,
          vendor,
          amount,
          currency,
          dueDate: dueDate ? new Date(dueDate) : null,
          status,
          direction,
          source: PayableSource.MANUAL,
          isRecurring: parseImportBoolean(ctx.cell(row, 'isRecurring')) ?? false,
          comment: ctx.cell(row, 'comment').trim() || null,
          paidAt: status === PayableStatus.PAID ? new Date() : null,
        }),
      );
      ctx.created.push({ kind: 'payable', id: saved.id });
      results.push({ index, status: 'created', id: saved.id });
    }
    return results;
  }

  private key(vendor: string, amount: number, dueDate: Date | string | null): string {
    const day = dueDate ? formatDay(new Date(dueDate)) : '';
    return `${nameKey(vendor)}|${amount.toFixed(2)}|${day}`; // not money: a dedupe key, not shown
  }
}
