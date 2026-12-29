import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { hasPermissions, type PermissionSubject } from '../../../common/authz/request-permissions';
import { Permission } from '../../../common/enums/permissions.enum';
import type { ListedRowBudget } from '../../../contracts';
import { Budget } from '../../../entities/budget.entity';
import { Category } from '../../../entities/category.entity';
import { Transaction } from '../../../entities/transaction.entity';
import { overlapsWindow, parseDateOnly } from '../../budgets/budget-period.util';
import { countsInBudgetSql, lastingInBudgetSql } from '../../budgets/spending-rows';

type ListedFacts = { id: string; categoryId: string | null; transactionDate: Date | string };
type Governing = Pick<Budget, 'id' | 'name' | 'categoryId' | 'startsOn' | 'endsOn'>;

/**
 * Where each listed row stands with the budgets, as their spent figures count
 * it: every budget on its category or a category above it whose window holds
 * its day (a budget's figure takes in every category under its one), nearest
 * first; and whether the shared rule counts the row now, never as it stands, or
 * once a waiting state clears. Budget names are for callers who may read budgets.
 */
@Injectable()
export class ListedRowBudgetsService {
  constructor(
    @InjectRepository(Transaction)
    private readonly transactions: Repository<Transaction>,
    @InjectRepository(Budget)
    private readonly budgets: Repository<Budget>,
    @InjectRepository(Category)
    private readonly categories: Repository<Category>,
  ) {}

  async withBudgets<T extends ListedFacts>(
    workspaceId: string,
    rows: T[],
    subject: PermissionSubject,
  ): Promise<Array<T & { budget: ListedRowBudget | null }>> {
    // A key scoped to transactions alone learns nothing about budgets through the list.
    const budgets =
      rows.length > 0 && hasPermissions([Permission.BUDGET_VIEW], subject)
        ? await this.budgets.find({
            where: { workspaceId },
            select: { id: true, name: true, categoryId: true, startsOn: true, endsOn: true },
            order: { name: 'ASC' },
          })
        : [];
    if (budgets.length === 0) return rows.map(row => Object.assign(row, { budget: null }));

    const [categories, states] = await Promise.all([
      this.categories.find({ where: { workspaceId }, select: { id: true, parentId: true } }),
      this.transactions
        .createQueryBuilder('t')
        .select('t.id', 'id')
        .addSelect(countsInBudgetSql('t'), 'counted')
        .addSelect(lastingInBudgetSql('t'), 'lasting')
        .where('t.workspace_id = :workspaceId', { workspaceId })
        .andWhere('t.id = ANY(:ids)', { ids: rows.map(row => row.id) })
        .getRawMany<{ id: string; counted: boolean; lasting: boolean }>(),
    ]);
    const parentOf = new Map(categories.map(category => [category.id, category.parentId ?? null]));
    const byCategory = new Map<string, Governing[]>();
    for (const budget of budgets) {
      byCategory.set(budget.categoryId, [...(byCategory.get(budget.categoryId) ?? []), budget]);
    }
    const stateOf = new Map(states.map(state => [state.id, state]));

    return rows.map(row => {
      const governing = governingBudgets(row, byCategory, parentOf);
      const state = stateOf.get(row.id);
      const budget: ListedRowBudget | null =
        governing.length === 0 || !state
          ? null
          : state.counted
            ? { state: 'counted', budgets: governing.map(({ id, name }) => ({ id, name })) }
            : { state: state.lasting ? 'later' : 'out' };
      return Object.assign(row, { budget });
    });
  }
}

/** Every budget up the row's category chain whose window holds its day, nearest category first. */
function governingBudgets(
  row: ListedFacts,
  byCategory: ReadonlyMap<string, Governing[]>,
  parentOf: ReadonlyMap<string, string | null>,
): Governing[] {
  const day = parseDateOnly(row.transactionDate);
  const found: Governing[] = [];
  let current = row.categoryId;
  // Bounded like the budgets' own subtree walk (`categoryIdsFor`): a deeper tree is a mistake.
  for (let depth = 0; current && depth < 6; depth++) {
    found.push(
      ...(byCategory.get(current) ?? []).filter(budget =>
        overlapsWindow({ start: day, end: day }, budget),
      ),
    );
    current = parentOf.get(current) ?? null;
  }
  return found;
}
