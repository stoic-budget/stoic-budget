import type { SelectQueryBuilder } from 'typeorm';
import { notAdjustmentSql } from '../../common/utils/counted-transactions.util';
import { type OwnerFilter, parseOwnerFilter } from '../../common/utils/transaction-owner.util';
import type { PaymentType, TransactionListQuery } from '../../contracts';
import type { Transaction } from '../../entities/transaction.entity';
import {
  awaitingCategorySql,
  UNCATEGORIZED_SQL_PARAMS,
} from '../categories/uncategorized-category';
import { AMOUNT_SQL, onSide } from '../payees/payee-flows';
import { transactionTagPairsSql } from '../tags/transaction-tag-pairs.util';

/** What `GET /transactions` narrows the list by. */
export interface TransactionListFilters {
  statementId?: string;
  walletId?: string;
  payeeId?: string;
  /** Rows carrying the tag, their own or their statement's or receipt's. */
  tagId?: string;
  paymentType?: PaymentType;
  dateFrom?: Date;
  dateTo?: Date;
  type?: string;
  categoryId?: string;
  /** Widens `categoryId` to its subcategories, at any depth. */
  subcategories?: boolean;
  currency?: string;
  convertTo?: string;
  owner?: OwnerFilter;
  /** Text in the payee, the counterparty, the purpose or the comment. */
  q?: string;
  amountMin?: number;
  amountMax?: number;
  tagIds?: string[];
  categoryIds?: string[];
  uncategorized?: boolean;
  untagged?: boolean;
  noPayee?: boolean;
  /** One side as income and spending count it: a refund is spending. */
  side?: 'income' | 'expense';
  page?: number;
  limit?: number;
}

/** `GET /transactions` query to filters; the snake_case spelling wins, the camelCase one is the fallback. */
export function listFiltersFromQuery(
  query: TransactionListQuery,
  selfMemberId: string | null,
): TransactionListFilters {
  const dateFrom = query.date_from || query.startDate;
  const dateTo = query.date_to || query.endDate;
  return {
    statementId: query.statement_id || query.statementId,
    walletId: query.walletId,
    payeeId: query.payeeId,
    tagId: query.tagId,
    paymentType: query.paymentType,
    dateFrom: dateFrom ? new Date(dateFrom) : undefined,
    dateTo: dateTo ? new Date(dateTo) : undefined,
    type: query.type,
    categoryId: query.category_id || query.categoryId,
    subcategories: query.subcategories === '1' ? true : undefined,
    currency: query.currency,
    convertTo: query.convert_to,
    owner: parseOwnerFilter(query.owner, selfMemberId),
    q: query.q?.trim() || undefined,
    amountMin: query.amountMin,
    amountMax: query.amountMax,
    tagIds: query.tagIds?.length ? [...query.tagIds] : undefined,
    categoryIds: query.categoryIds?.length ? [...query.categoryIds] : undefined,
    uncategorized: query.uncategorized,
    untagged: query.untagged,
    noPayee: query.noPayee,
    side: query.side,
    page: query.page ?? 1,
    limit: query.limit ?? 50,
  };
}

/** `value` matched literally inside LIKE: its `\`, `%` and `_` lose their meaning. */
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, match => `\\${match}`);
}

/** Rows the viewer may read as they are: anyone's but another member's private ones. */
const READABLE_SQL =
  '(transaction.isPrivate = false OR transaction.ownerMemberId = :viewerMemberId)';

/**
 * The transactions carrying a tag the viewer may see, however they got it,
 * scoped to the list's workspace.
 */
const TAGGED_SQL = `SELECT tag_pairs.transaction_id FROM (${transactionTagPairsSql(':viewerMemberId')}) tag_pairs`;

/** The list's filters other than the owner, on a query aliased `transaction` with `payee` joined. */
export function applyListFilters(
  query: SelectQueryBuilder<Transaction>,
  filters: TransactionListFilters,
  viewerMemberId: string | null = null,
): void {
  if (filters.statementId) {
    query.andWhere('transaction.statementId = :statementId', {
      statementId: filters.statementId,
    });
  }

  if (filters.walletId) {
    query.andWhere('transaction.walletId = :walletId', { walletId: filters.walletId });
  }

  if (filters.payeeId) {
    query.andWhere('transaction.payeeId = :payeeId', { payeeId: filters.payeeId });
    // Another member's private row hides its payee, so the filter must not reveal it either.
    query.andWhere(READABLE_SQL, { viewerMemberId });
  }

  if (filters.tagId) {
    // The pairs are bound to the list's own `:workspaceId`: another workspace's tag picks nothing.
    query.andWhere(`transaction.id IN (${TAGGED_SQL} WHERE tag_pairs.tag_id = :tagId)`, {
      tagId: filters.tagId,
      viewerMemberId,
    });
    // Which tag another member's private row carries is what it hides.
    query.andWhere(
      '(transaction.isPrivate = false OR transaction.ownerMemberId = :viewerMemberId)',
      { viewerMemberId },
    );
  }

  if (filters.paymentType) {
    query.andWhere('transaction.paymentType = :paymentType', {
      paymentType: filters.paymentType,
    });
    // Another member's private row hides its type, so the filter must not reveal it either.
    query.andWhere(READABLE_SQL, { viewerMemberId });
  }

  if (filters.dateFrom) {
    query.andWhere('transaction.transactionDate >= :dateFrom', {
      dateFrom: filters.dateFrom,
    });
  }

  if (filters.dateTo) {
    query.andWhere('transaction.transactionDate <= :dateTo', {
      dateTo: filters.dateTo,
    });
  }

  if (filters.type === 'transfer') {
    // A balance adjustment is paired with itself to stay out of spending; it moved no money.
    query
      .andWhere('transaction.transferPairId IS NOT NULL')
      .andWhere(notAdjustmentSql('transaction'));
  } else if (filters.type) {
    query.andWhere('transaction.transactionType = :type', { type: filters.type });
  }

  if (filters.categoryId && filters.subcategories) {
    // The category and everything under it, in the caller's workspace (`:workspaceId`
    // is the list's own filter); UNION stops on a loop of parents.
    query.andWhere(
      `transaction.categoryId IN (WITH RECURSIVE tree(id) AS (
        SELECT id FROM categories WHERE id = :categoryId AND workspace_id = :workspaceId
        UNION SELECT child.id FROM categories child JOIN tree ON child.parent_id = tree.id
          WHERE child.workspace_id = :workspaceId
      ) SELECT id FROM tree)`,
      { categoryId: filters.categoryId },
    );
  } else if (filters.categoryId) {
    query.andWhere('transaction.categoryId = :categoryId', {
      categoryId: filters.categoryId,
    });
  }

  if (filters.currency) {
    query.andWhere('UPPER(transaction.currency) = :currency', {
      currency: filters.currency.toUpperCase(),
    });
  }

  applySearchFilters(query, filters, viewerMemberId);
}

/** Text, amount, tags, several categories and the "missing" toggles. */
function applySearchFilters(
  query: SelectQueryBuilder<Transaction>,
  filters: TransactionListFilters,
  viewerMemberId: string | null,
): void {
  if (filters.q) {
    // Another member's private row reads as a placeholder, so its text must not match either.
    query.andWhere(
      `(${READABLE_SQL} AND (transaction.counterpartyName ILIKE :q OR transaction.paymentPurpose ILIKE :q OR transaction.comments ILIKE :q OR payee.name ILIKE :q))`,
      { q: `%${escapeLikePattern(filters.q)}%`, viewerMemberId },
    );
  }

  if (filters.amountMin !== undefined) {
    query.andWhere(`${AMOUNT_SQL} >= :amountMin`, { amountMin: filters.amountMin });
  }

  if (filters.amountMax !== undefined) {
    query.andWhere(`${AMOUNT_SQL} <= :amountMax`, { amountMax: filters.amountMax });
  }

  if (filters.categoryIds?.length) {
    query.andWhere('transaction.categoryId IN (:...categoryIds)', {
      categoryIds: filters.categoryIds,
    });
  }

  if (filters.uncategorized) {
    query.andWhere(awaitingCategorySql('transaction'), UNCATEGORIZED_SQL_PARAMS);
  }

  // The tag pairs read the workspace from the `:workspaceId` the list is scoped by.
  // Which tag another member's private row carries is what it hides, so those
  // rows are left out of both rather than told apart.
  if (filters.tagIds?.length) {
    query.andWhere(`transaction.id IN (${TAGGED_SQL} WHERE tag_pairs.tag_id IN (:...tagIds))`, {
      tagIds: filters.tagIds,
      viewerMemberId,
    });
    query.andWhere(READABLE_SQL, { viewerMemberId });
  }

  if (filters.untagged) {
    query.andWhere(`transaction.id NOT IN (${TAGGED_SQL})`, { viewerMemberId });
    query.andWhere(READABLE_SQL, { viewerMemberId });
  }

  if (filters.noPayee) {
    // Another member's private row hides its payee, so it is left out rather than told apart.
    query.andWhere(`(transaction.payeeId IS NULL AND ${READABLE_SQL})`, { viewerMemberId });
  }

  if (filters.side) {
    query.andWhere(onSide(filters.side));
  }
}
