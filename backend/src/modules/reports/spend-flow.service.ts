import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository, SelectQueryBuilder } from 'typeorm';
import {
  incomeSideSql,
  netFlowAmountSql,
  spendingSideSql,
} from '../../common/utils/counted-transactions.util';
import { applyOwnerFilter, parseOwnerFilter } from '../../common/utils/transaction-owner.util';
import { redactedSql } from '../../common/utils/transaction-privacy.util';
import type { SpendFlowQuery } from '../../contracts';
import { type MissingRate, rated } from '../../contracts/money/rated';
import { Category } from '../../entities/category.entity';
import { FileType } from '../../entities/statement.entity';
import { Transaction } from '../../entities/transaction.entity';
import { Workspace } from '../../entities/workspace.entity';
import { convertRows, DAY_SQL, loadDayConverter } from '../exchange-rates/day-converter';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { normalizeCurrency } from '../goals/goal-money.util';
import type { RatedSpendFlow } from './spend-flow.types';
import { buildSpendFlow, buildTagFlow } from './spend-flow.util';
import { markIncompleteNodes, markIncompleteTags } from './spend-flow-incomplete';
import { countedFlowsQuery, perTag } from './tag-flows.util';

const DEFAULT_MERCHANTS_PER_CATEGORY = 3;
const MAX_CATEGORIES = 6;
const MIN_MERCHANT_SHARE = 0.01;
const MAX_MERCHANTS = 10;

interface MerchantTotalRow {
  categoryId: string | null;
  merchantKey: string | null;
  merchantName: string | null;
  currency: string | null;
  day: string;
  total: string;
  count: string;
}

interface TagTotalRow {
  tagId: string;
  name: string;
  currency: string | null;
  day: string;
  total: string;
  count: string;
}

export interface SpendFlowResponse extends Omit<RatedSpendFlow, 'total'> {
  /** Null while a currency has no rate: see `missing`. */
  total: number | null;
  missing: MissingRate[];
  currency: string;
  type: 'income' | 'expense';
  dateFrom: string | null;
  dateTo: string | null;
}

/**
 * The analytics sankeys: total → categories → merchants (or subcategories),
 * total → merchants, and total → tags. Reads transactions, not statements,
 * because only transactions carry a category.
 */
@Injectable()
export class SpendFlowService {
  constructor(
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    @InjectRepository(Category)
    private readonly categoryRepository: Repository<Category>,
    @InjectRepository(Workspace)
    private readonly workspaceRepository: Repository<Workspace>,
    private readonly exchangeRatesService: ExchangeRatesService,
  ) {}

  async getSpendFlow(
    workspaceId: string,
    query: SpendFlowQuery,
    selfMemberId: string | null = null,
  ): Promise<SpendFlowResponse> {
    const type = query.type ?? 'expense';
    const currency = await this.getWorkspaceCurrency(workspaceId);
    const flow =
      query.groupBy === 'tag'
        ? await this.tagFlow(workspaceId, query, type, selfMemberId, currency)
        : await this.categoryFlow(workspaceId, query, type, selfMemberId, currency);

    return {
      ...flow,
      currency,
      type,
      dateFrom: query.dateFrom ?? null,
      dateTo: query.dateTo ?? null,
    };
  }

  /** The transactions the sankey counts, with the page's filters; no selection yet. */
  private countedTransactions(
    workspaceId: string,
    query: SpendFlowQuery,
    type: 'income' | 'expense',
    selfMemberId: string | null,
  ): SelectQueryBuilder<Transaction> {
    // Money back into an expense category lowers spending: it is on the expense side, not income.
    const qb = countedFlowsQuery(this.transactionRepository, workspaceId, selfMemberId).andWhere(
      type === 'income' ? incomeSideSql('t') : spendingSideSql('t'),
    );
    applyOwnerFilter(qb, 't', parseOwnerFilter(query.owner, selfMemberId));

    // No date means all time, the way the top-spenders table reads it.
    if (query.dateFrom) {
      qb.andWhere('t.transaction_date >= :dateFrom', { dateFrom: query.dateFrom });
    }
    if (query.dateTo) {
      qb.andWhere('t.transaction_date <= :dateTo', { dateTo: query.dateTo });
    }

    const statuses = splitList(query.statuses);
    if (statuses.length > 0) {
      // Enum columns are compared as text: the page sends statuses such as
      // "unreported" that are not enum members, and an enum cast would throw.
      qb.andWhere('statement.status::text IN (:...statuses)', { statuses });
    }
    const bankNames = splitList(query.bankNames);
    if (bankNames.length > 0) {
      qb.andWhere('statement.bank_name::text IN (:...bankNames)', { bankNames });
    }
    const userIds = splitList(query.userIds).filter(id => UUID.test(id));
    if (userIds.length > 0) {
      qb.andWhere('statement.user_id IN (:...userIds)', { userIds });
    }
    applyDocumentType(qb, query.documentType?.trim().toLowerCase());
    return qb;
  }

  private async categoryFlow(
    workspaceId: string,
    query: SpendFlowQuery,
    type: 'income' | 'expense',
    selfMemberId: string | null,
    currency: string,
  ): Promise<Omit<SpendFlowResponse, 'currency' | 'type' | 'dateFrom' | 'dateTo'>> {
    // Same merchant key as goal flow and subscription detection. Another
    // member's private rows count under the placeholder, key and label alike.
    const merchant = redactedSql(
      't',
      'LOWER(TRIM(COALESCE(t.vendor_normalized, t.counterparty_name)))',
    );
    const qb = this.countedTransactions(workspaceId, query, type, selfMemberId)
      .select('t.category_id', 'categoryId')
      .addSelect(merchant, 'merchantKey')
      // vendor_normalized is stored lower-cased: fine as a key, not as a label.
      .addSelect(
        `COALESCE(MAX(${redactedSql('t', 'TRIM(t.counterparty_name)')}), MAX(${redactedSql('t', 'TRIM(t.vendor_normalized)')}))`,
        'merchantName',
      )
      .addSelect('t.currency', 'currency')
      .addSelect(DAY_SQL, 'day')
      .addSelect(netFlowAmountSql('t'), 'total')
      .addSelect('COUNT(*)', 'count');

    const [rows, categories] = await Promise.all([
      qb
        .groupBy('t.category_id')
        .addGroupBy(merchant)
        .addGroupBy('t.currency')
        .addGroupBy(DAY_SQL)
        .addGroupBy(netFlowAmountSql('t'))
        .getRawMany<MerchantTotalRow>(),
      this.categoryRepository.find({
        where: { workspaceId },
        select: {
          id: true,
          name: true,
          parentId: true,
          color: true,
        },
      }),
    ]);

    // Each day at its own rate, as the cash-flow map beside it.
    const convert = await this.dayConverter(rows, currency, workspaceId);
    const flow = buildSpendFlow(
      rows.map(row => ({
        categoryId: row.categoryId,
        merchantKey: row.merchantKey,
        merchantName: row.merchantName,
        amount: convertRows(convert, { ...row, amount: row.total }, currency),
      })),
      categories.map(category => ({
        id: category.id,
        name: category.name,
        parentId: category.parentId,
        color: category.color ?? null,
      })),
      {
        groupBy: query.groupBy ?? 'category-merchant',
        merchantsPerCategory: query.merchantsPerCategory ?? DEFAULT_MERCHANTS_PER_CATEGORY,
        maxMerchants: MAX_MERCHANTS,
        maxCategories: MAX_CATEGORIES,
        minMerchantShare: MIN_MERCHANT_SHARE,
        currency,
      },
    );
    return this.withRates(markIncompleteNodes(flow, rows, convert, currency, categories), convert);
  }

  /**
   * Total → tags: each counted transaction once per tag it carries. Another
   * member's private rows stay out: which tag they carry is what they hide.
   */
  private async tagFlow(
    workspaceId: string,
    query: SpendFlowQuery,
    type: 'income' | 'expense',
    selfMemberId: string | null,
    currency: string,
  ): Promise<Omit<SpendFlowResponse, 'currency' | 'type' | 'dateFrom' | 'dateTo'>> {
    const rows = await perTag(this.countedTransactions(workspaceId, query, type, selfMemberId))
      .innerJoin('tags', 'tag', 'tag.id = tp.tag_id')
      .select('tp.tag_id', 'tagId')
      .addSelect('MAX(tag.name)', 'name')
      .addSelect('t.currency', 'currency')
      .addSelect(DAY_SQL, 'day')
      .addSelect(netFlowAmountSql('t'), 'total')
      .addSelect('COUNT(*)', 'count')
      .groupBy('tp.tag_id')
      .addGroupBy('t.currency')
      .addGroupBy(DAY_SQL)
      .addGroupBy(netFlowAmountSql('t'))
      .getRawMany<TagTotalRow>();

    const convert = await this.dayConverter(rows, currency, workspaceId);
    const flow = buildTagFlow(
      rows.map(row => ({
        tagId: row.tagId,
        name: row.name,
        amount: convertRows(convert, { ...row, amount: row.total }, currency),
      })),
      {
        groupBy: 'tag',
        merchantsPerCategory: DEFAULT_MERCHANTS_PER_CATEGORY,
        maxMerchants: MAX_MERCHANTS,
        maxCategories: MAX_CATEGORIES,
        minMerchantShare: MIN_MERCHANT_SHARE,
        currency,
      },
    );
    return this.withRates(markIncompleteTags(flow, rows, convert, currency), convert);
  }

  /** The flow with the total a dash while a currency has no rate; the rated parts stay as they are. */
  private withRates(flow: RatedSpendFlow, convert: { missingFrom: MissingRate[] }) {
    const { known, missing } = rated(convert.missingFrom);
    return { ...flow, total: known(flow.total), missing };
  }

  /** A row without a currency is in the workspace's. */
  private dayConverter(
    rows: Array<{ currency: string | null; day: string }>,
    currency: string,
    workspaceId: string,
  ) {
    const days = rows.map(row => ({ currency: row.currency ?? currency, day: row.day }));
    return loadDayConverter(this.exchangeRatesService, currency, days, workspaceId);
  }

  private async getWorkspaceCurrency(workspaceId: string): Promise<string> {
    const workspace = await this.workspaceRepository.findOne({
      where: { id: workspaceId },
      select: {
        id: true,
        currency: true,
      },
    });
    return normalizeCurrency(workspace?.currency);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FILE_TYPES = new Set<string>(Object.values(FileType));

/**
 * The Type chip, read the way the table reads it: a file type matches the
 * statement, "receipt" matches transactions a receipt points at,
 * and any other value (expense, trip, …) matches nothing, as in the table.
 */
function applyDocumentType(qb: SelectQueryBuilder<Transaction>, type: string | undefined): void {
  if (!type) {
    return;
  }
  if (FILE_TYPES.has(type)) {
    qb.andWhere('statement.file_type::text = :fileType', { fileType: type });
    return;
  }
  if (type === 'receipt') {
    qb.andWhere(
      `EXISTS (SELECT 1 FROM receipts r WHERE r.workspace_id = t.workspace_id AND r.deleted_at IS NULL
        AND (r.transaction_id = t.id OR (t.statement_id IS NOT NULL AND r.statement_id = t.statement_id)))`,
    );
    return;
  }
  qb.andWhere('1 = 0');
}

function splitList(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);
}
