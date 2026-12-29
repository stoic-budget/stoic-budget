import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { ensureCanEdit } from '../../common/utils/ensure-can-edit.util';
import { assertCategoryTypeChangeable } from '../../common/utils/tax-lock.util';
import type { CategoryMergePreview, CategoryMergeResult, MergeCategoryBody } from '../../contracts';
import { Transaction, WorkspaceMember } from '../../entities';
import { ActorType, AuditAction, EntityType } from '../../entities/audit-event.entity';
import { Category } from '../../entities/category.entity';
import { AuditService } from '../audit/audit.service';
import { assertNoSubcategories } from './category-delete';

type Counts = Omit<CategoryMergePreview, 'conflicts'>;
type Budget = {
  id: string;
  name: string;
  period_type: string;
  currency: string;
  limit_amount: string;
  goal_id: string | null;
};

/** Tables whose `category_id` follows a merge without a rule of its own (none has a unique key on it). */
const PLAIN_REFERENCES = [
  'subscriptions',
  'payees',
  'custom_tables',
  'journal_lines',
  'invoice_line_items',
  'credit_note_line_items',
] as const;

/**
 * Merges one category into another: everything that points at the first moves
 * to the second, in one transaction, and the first is deleted. Both must be
 * the workspace's own, of one type, and the first must be a plain, non-system
 * category without subcategories (no group merging).
 */
@Injectable()
export class CategoryMergeService {
  constructor(
    @InjectRepository(Category)
    private readonly categories: Repository<Category>,
    @InjectRepository(Transaction)
    private readonly transactions: Repository<Transaction>,
    @InjectRepository(WorkspaceMember)
    private readonly members: Repository<WorkspaceMember>,
    private readonly auditService: AuditService,
  ) {}

  private async pair(workspaceId: string, id: string, intoId: string) {
    const [source, target] = await Promise.all([
      this.categories.findOne({ where: { id, workspaceId }, relations: { children: true } }),
      this.categories.findOne({ where: { id: intoId, workspaceId } }),
    ]);
    if (!(source && target)) {
      throw new NotFoundException(appError('CATEGORY_NOT_FOUND'));
    }
    if (source.id === target.id || source.type !== target.type || source.isSystem) {
      throw new BadRequestException(appError('CATEGORY_MERGE_INVALID'));
    }
    assertNoSubcategories(source);
    return { source, target };
  }

  async preview(workspaceId: string, id: string, intoId: string): Promise<CategoryMergePreview> {
    const { source, target } = await this.pair(workspaceId, id, intoId);
    const manager = this.categories.manager;
    const counts = await this.count(manager, workspaceId, source.id, target.id);
    const conflicts = await this.conflicts(manager, workspaceId, source.id, target.id);
    return { ...counts, conflicts: conflicts.map(c => c.view) };
  }

  private async count(
    manager: EntityManager,
    workspaceId: string,
    id: string,
    into: string,
  ): Promise<Counts> {
    const one = async (sql: string, params: unknown[]): Promise<number> =>
      Number((await manager.query(sql, params))[0].n);
    const others = await Promise.all(
      PLAIN_REFERENCES.map(table =>
        one(`SELECT count(*)::int n FROM ${table} WHERE category_id = $1`, [id]),
      ),
    );
    // Rows the survivor already has an equal of stay behind and go with the category.
    const mappings = await one(
      `SELECT count(*)::int n FROM income_tax_line_mappings m
        WHERE m.workspace_id = $1 AND m.category_id = $2 AND NOT EXISTS (
          SELECT 1 FROM income_tax_line_mappings o
           WHERE o.workspace_id = $1 AND o.form_key = m.form_key AND o.category_id = $3)`,
      [workspaceId, id, into],
    );
    const taxRules = await one(
      `SELECT count(*)::int n FROM tax_rules r
        WHERE r.workspace_id = $1 AND r.category_id = $2 AND NOT EXISTS (
          SELECT 1 FROM tax_rules o
           WHERE o.workspace_id = $1 AND o.category_id = $3 AND o.direction = r.direction)`,
      [workspaceId, id, into],
    );
    return {
      transactions: await one(
        'SELECT count(*)::int n FROM transactions WHERE workspace_id = $1 AND (category_id = $2 OR private_category_id = $2)',
        [workspaceId, id],
      ),
      statements: await one(
        'SELECT count(*)::int n FROM statements WHERE workspace_id = $1 AND category_id = $2',
        [workspaceId, id],
      ),
      rules: await one(
        "SELECT count(*)::int n FROM categorization_rules WHERE workspace_id = $1 AND result->>'categoryId' = $2::text",
        [workspaceId, id],
      ),
      budgets: await one(
        'SELECT count(*)::int n FROM budgets WHERE workspace_id = $1 AND category_id = $2',
        [workspaceId, id],
      ),
      other: others.reduce((sum, n) => sum + n, 0) + mappings + taxRules,
    };
  }

  /** Budgets of both categories for one period (and goal): one has to go. */
  private async conflicts(manager: EntityManager, workspaceId: string, from: string, to: string) {
    const pairs: Array<{
      source: Budget;
      kept: Budget;
      view: CategoryMergePreview['conflicts'][number];
    }> = [];
    const sources = await manager.query<Budget[]>(
      'SELECT id, name, period_type, currency, limit_amount, goal_id FROM budgets WHERE workspace_id = $1 AND category_id = $2',
      [workspaceId, from],
    );
    const targets = await manager.query<Budget[]>(
      'SELECT id, name, period_type, currency, limit_amount, goal_id FROM budgets WHERE workspace_id = $1 AND category_id = $2',
      [workspaceId, to],
    );
    for (const source of sources) {
      const kept = targets.find(
        t =>
          t.period_type === source.period_type && (t.goal_id ?? null) === (source.goal_id ?? null),
      );
      if (kept) {
        pairs.push({
          source,
          kept,
          view: {
            name: kept.name,
            periodType: kept.period_type,
            currency: kept.currency,
            keptLimit: Number(kept.limit_amount),
            removedLimit: Number(source.limit_amount),
            canAdd: kept.currency === source.currency,
          },
        });
      }
    }
    return pairs;
  }

  async merge(
    workspaceId: string,
    userId: string,
    id: string,
    body: MergeCategoryBody,
  ): Promise<CategoryMergeResult> {
    await ensureCanEdit(
      this.members,
      workspaceId,
      userId,
      'canEditCategories',
      'CATEGORIES_EDIT_FORBIDDEN',
    );
    const { source, target } = await this.pair(workspaceId, id, body.intoId);
    // A filed return was built from these rows: they are not moved to another category quietly.
    await assertCategoryTypeChangeable(this.transactions, workspaceId, source.id);

    const moved = await this.categories.manager.transaction(async manager => {
      const counts = await this.count(manager, workspaceId, source.id, target.id);
      const conflicts = await this.conflicts(manager, workspaceId, source.id, target.id);
      if (
        conflicts.length > 0 &&
        (!body.budgets || (body.budgets === 'add' && conflicts.some(c => !c.view.canAdd)))
      ) {
        throw new BadRequestException(appError('CATEGORY_MERGE_INVALID'));
      }
      for (const { source: gone, kept } of conflicts) {
        if (body.budgets === 'add') {
          await manager.query(
            'UPDATE budgets SET limit_amount = limit_amount + $1 WHERE id = $2 AND workspace_id = $3',
            [gone.limit_amount, kept.id, workspaceId],
          );
        }
        await manager.query('DELETE FROM budgets WHERE id = $1 AND workspace_id = $2', [
          gone.id,
          workspaceId,
        ]);
      }
      const to = target.id;
      const from = source.id;
      await manager.query(
        'UPDATE transactions SET category_id = $3 WHERE workspace_id = $1 AND category_id = $2',
        [workspaceId, from, to],
      );
      await manager.query(
        'UPDATE transactions SET private_category_id = $3 WHERE workspace_id = $1 AND private_category_id = $2',
        [workspaceId, from, to],
      );
      await manager.query(
        'UPDATE statements SET category_id = $3 WHERE workspace_id = $1 AND category_id = $2',
        [workspaceId, from, to],
      );
      // A receipt keeps its category (and its split lines') in parsed_data: it is
      // copied onto the row the receipt books, so it must not name a deleted one.
      await manager.query(
        `UPDATE receipts SET parsed_data = jsonb_set(parsed_data, '{categoryId}', to_jsonb($3::text))
          WHERE workspace_id = $1 AND parsed_data->>'categoryId' = $2::text`,
        [workspaceId, from, to],
      );
      await manager.query(
        `UPDATE receipts SET parsed_data = jsonb_set(parsed_data, '{lineItems}', (
           SELECT jsonb_agg(CASE WHEN l->>'categoryId' = $2::text
             THEN jsonb_set(l, '{categoryId}', to_jsonb($3::text)) ELSE l END ORDER BY i)
             FROM jsonb_array_elements(parsed_data->'lineItems') WITH ORDINALITY AS t(l, i)))
          WHERE workspace_id = $1
            AND parsed_data->'lineItems' @> jsonb_build_array(jsonb_build_object('categoryId', $2::text))`,
        [workspaceId, from, to],
      );
      await manager.query(
        'UPDATE budgets SET category_id = $3 WHERE workspace_id = $1 AND category_id = $2',
        [workspaceId, from, to],
      );
      await manager.query(
        `UPDATE categorization_rules SET result = jsonb_set(result, '{categoryId}', to_jsonb($3::text))
          WHERE workspace_id = $1 AND result->>'categoryId' = $2::text`,
        [workspaceId, from, to],
      );
      await manager.query(
        `UPDATE report_schedules SET category_ids = (
           SELECT COALESCE(jsonb_agg(DISTINCT CASE WHEN e = to_jsonb($2::text) THEN to_jsonb($3::text) ELSE e END), '[]'::jsonb)
             FROM jsonb_array_elements(category_ids) e)
          WHERE workspace_id = $1 AND category_ids @> to_jsonb($2::text)`,
        [workspaceId, from, to],
      );
      await manager.query(
        `UPDATE income_tax_line_mappings m SET category_id = $3
          WHERE m.workspace_id = $1 AND m.category_id = $2 AND NOT EXISTS (
            SELECT 1 FROM income_tax_line_mappings o
             WHERE o.workspace_id = $1 AND o.form_key = m.form_key AND o.category_id = $3)`,
        [workspaceId, from, to],
      );
      // A rule the survivor has an equal of (same direction) stays behind and goes with the category.
      await manager.query(
        `UPDATE tax_rules r SET category_id = $3
          WHERE r.workspace_id = $1 AND r.category_id = $2 AND NOT EXISTS (
            SELECT 1 FROM tax_rules o
             WHERE o.workspace_id = $1 AND o.category_id = $3 AND o.direction = r.direction)`,
        [workspaceId, from, to],
      );
      // The DATEV account of the category follows it, unless the survivor has its own.
      await manager.query(
        `UPDATE workspace_service_settings SET config = jsonb_set(config, '{accounts}',
           CASE WHEN (config->'accounts') ? $3 THEN (config->'accounts') - $2::text
                ELSE ((config->'accounts') - $2::text) || jsonb_build_object($3::text, config->'accounts'->$2::text) END)
          WHERE workspace_id = $1 AND key = 'datev' AND (config->'accounts') ? $2`,
        [workspaceId, from, to],
      );
      for (const table of PLAIN_REFERENCES) {
        await manager.query(`UPDATE ${table} SET category_id = $2 WHERE category_id = $1`, [
          from,
          to,
        ]);
      }
      await manager.query('DELETE FROM categories WHERE id = $1 AND workspace_id = $2', [
        from,
        workspaceId,
      ]);
      return counts;
    });

    await this.auditService.createEvent({
      workspaceId,
      actorType: ActorType.USER,
      actorId: userId,
      entityType: EntityType.CATEGORY,
      entityId: source.id,
      action: AuditAction.DELETE,
      diff: { before: source, after: null },
      meta: {
        mergedInto: target.id,
        mergedIntoName: target.name,
        mergedFromName: source.name,
        moved,
      },
      isUndoable: false,
    });
    return { ...moved, intoId: target.id };
  }
}
