import { BudgetPeriodType } from '../../../entities/budget.entity';
import { budgetsByCategory, upsertBudget } from '../helpers/budget-upsert';
import {
  currencyProblemRow,
  normalizeCurrencyCode,
  parseImportNumber,
  statedCurrency,
} from '../helpers/import-values';
import { isUnsupportedFrequency, resolveWording } from '../money-wording';
import type { ImportContext, ImportTarget, RowResult } from './target.types';

const PERIODS = new Set<string>(Object.values(BudgetPeriodType));

/**
 * A budget's period read as a subscription's is ("12 months" is a year, not a month); a blank or
 * unknown cell is monthly, as before. Undefined for a period a budget has none of, such as two
 * weeks or half a year: read as a week or a year, its limit would be twice or half the sheet's.
 */
function budgetPeriod(raw: string): BudgetPeriodType | undefined {
  if (isUnsupportedFrequency(raw)) {
    return undefined;
  }
  const period = resolveWording('subscriptionFrequency', raw) ?? BudgetPeriodType.MONTHLY;
  return PERIODS.has(period) ? (period as BudgetPeriodType) : undefined;
}

/**
 * One budget per category and period (goal-less). An existing one gets its
 * limit replaced, keeping the old limit for undo; a new category is created.
 */
export class BudgetsTarget implements ImportTarget {
  readonly kind = 'budgets' as const;

  async run(rows: string[][], ctx: ImportContext, dryRun: boolean): Promise<RowResult[]> {
    const byKey = await budgetsByCategory(ctx);
    const seenInFile = new Set<string>();
    const results: RowResult[] = [];
    for (const [index, row] of rows.entries()) {
      const categoryName = ctx.cell(row, 'category').trim();
      const {
        value,
        currency: cellCurrency,
        problem,
      } = parseImportNumber(ctx.cell(row, 'limit'), ctx.currency, ctx.cell(row, 'currency'));
      if (!categoryName) {
        results.push({ index, status: 'error', reason: 'category' });
        continue;
      }
      if (value === null || value <= 0) {
        results.push({ index, status: 'error', reason: 'limit' });
        continue;
      }
      if (problem) {
        results.push(currencyProblemRow(index, problem));
        continue;
      }
      const periodType = budgetPeriod(ctx.cell(row, 'periodType'));
      if (periodType === undefined) {
        results.push({ index, status: 'error', reason: 'periodType' });
        continue;
      }
      const fileKey = `${categoryName.toLowerCase()}|${periodType}`;
      if (seenInFile.has(fileKey)) {
        results.push({ index, status: 'skipped', reason: 'duplicate' });
        continue;
      }
      seenInFile.add(fileKey);
      if (dryRun) {
        // Category lookup is read-only in a dry run; new categories count as created.
        results.push({ index, status: 'created' });
        continue;
      }
      const categoryId = await ctx.category(categoryName, 'expense');
      if (!categoryId) {
        results.push({ index, status: 'error', reason: 'category' });
        continue;
      }
      const outcome = await upsertBudget(ctx, byKey, {
        categoryId,
        periodType,
        limit: value,
        currency: normalizeCurrencyCode(ctx.cell(row, 'currency')) ?? cellCurrency ?? ctx.currency,
        stated: statedCurrency(ctx.cell(row, 'currency'), ctx.cell(row, 'limit')),
        name: ctx.cell(row, 'name').trim() || categoryName,
      });
      results.push({ index, ...outcome });
    }
    return results;
  }
}
