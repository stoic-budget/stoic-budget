import { billingDayAfter } from '../../../common/utils/billing-day.util';
import { formatDay } from '../../../contracts/money/day';
import {
  Subscription,
  SubscriptionFrequency,
  SubscriptionStatus,
} from '../../../entities/subscription.entity';
import {
  currencyProblemRow,
  detectDateOrder,
  isBlank,
  nameKey,
  normalizeCurrencyCode,
  parseImportDate,
  parseImportNumber,
  statedCurrency,
} from '../helpers/import-values';
import { isUnsupportedFrequency, resolveWording } from '../money-wording';
import type { ImportContext, ImportTarget, RowResult } from './target.types';

/**
 * One subscription per vendor: a known vendor gets its amount, frequency and
 * next charge date refreshed (old values kept for undo), a new one is created.
 */
export class SubscriptionsTarget implements ImportTarget {
  readonly kind = 'subscriptions' as const;

  async run(rows: string[][], ctx: ImportContext, dryRun: boolean): Promise<RowResult[]> {
    const repo = ctx.manager.getRepository(Subscription);
    const existing = await repo.find({ where: { workspaceId: ctx.workspaceId } });
    const byVendor = new Map(existing.map(item => [nameKey(item.vendorName), item]));
    const seenInFile = new Set<string>();
    // One date that reads only one way (`01/15/2026`) settles the column's order.
    const order = detectDateOrder(rows.map(row => ctx.cell(row, 'nextChargeDate')));
    const results: RowResult[] = [];
    for (const [index, row] of rows.entries()) {
      const vendorName = ctx.cell(row, 'vendorName').trim();
      const {
        value,
        currency: cellCurrency,
        problem,
      } = parseImportNumber(ctx.cell(row, 'amount'), ctx.currency, ctx.cell(row, 'currency'));
      if (!vendorName) {
        results.push({ index, status: 'error', reason: 'vendorName' });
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
      if (isUnsupportedFrequency(ctx.cell(row, 'frequency'))) {
        results.push({ index, status: 'error', reason: 'frequency' });
        continue;
      }
      const key = nameKey(vendorName);
      if (seenInFile.has(key)) {
        results.push({ index, status: 'skipped', reason: 'duplicate' });
        continue;
      }
      seenInFile.add(key);
      const amount = Math.abs(value);
      const frequency =
        (resolveWording(
          'subscriptionFrequency',
          ctx.cell(row, 'frequency'),
        ) as SubscriptionFrequency | null) ?? SubscriptionFrequency.MONTHLY;
      const nextChargeDate = parseImportDate(ctx.cell(row, 'nextChargeDate'), order);
      const currency =
        normalizeCurrencyCode(ctx.cell(row, 'currency')) ?? cellCurrency ?? ctx.currency;
      const current = byVendor.get(key);
      if (current) {
        const stated = statedCurrency(ctx.cell(row, 'currency'), ctx.cell(row, 'amount'));
        const unchanged =
          Number(current.amount) === amount &&
          current.frequency === frequency &&
          (stated === null || stated === current.currency?.toUpperCase()) &&
          (nextChargeDate === null ||
            (current.nextChargeDate &&
              formatDay(new Date(current.nextChargeDate)) === nextChargeDate));
        if (unchanged) {
          results.push({ index, status: 'skipped', reason: 'unchanged', id: current.id });
          continue;
        }
        if (!dryRun) {
          ctx.updated.push({
            kind: 'subscription',
            id: current.id,
            before: {
              amount: Number(current.amount),
              frequency: current.frequency,
              nextChargeDate: current.nextChargeDate,
              // Undone together: the date and the billing day the import set.
              billingDay: current.billingDay,
              currency: current.currency,
            },
          });
          await repo.update(current.id, {
            amount,
            frequency,
            // Only a currency the row states changes it; a row that moves the price keeps it.
            currency: stated ?? current.currency,
            // A plain update runs no entity hook: the billing day is set here.
            ...(nextChargeDate
              ? {
                  nextChargeDate: new Date(nextChargeDate),
                  billingDay: billingDayAfter(nextChargeDate, current.billingDay ?? null),
                }
              : {}),
          });
        }
        results.push({ index, status: 'updated', id: current.id });
        continue;
      }
      if (dryRun) {
        results.push({ index, status: 'created' });
        continue;
      }
      const categoryName = ctx.cell(row, 'category');
      const saved = await repo.save(
        repo.create({
          workspaceId: ctx.workspaceId,
          createdById: ctx.userId,
          vendorName,
          amount,
          frequency,
          currency,
          nextChargeDate: nextChargeDate ? new Date(nextChargeDate) : null,
          categoryId: isBlank(categoryName) ? null : await ctx.category(categoryName, 'expense'),
          status: SubscriptionStatus.ACTIVE,
        }),
      );
      ctx.created.push({ kind: 'subscription', id: saved.id });
      results.push({ index, status: 'created', id: saved.id });
    }
    return results;
  }
}
