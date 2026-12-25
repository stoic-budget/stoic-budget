import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { FileStorageService } from '../../common/services/file-storage.service';
import { visibleTagSql } from '../../common/utils/tag-privacy.util';
import { PRIVACY_VIEWER_PARAM } from '../../common/utils/transaction-privacy.util';
import { clockDate } from '../../common/utils/workspace-clock.util';
import type { StatementsQuery } from '../../contracts';
import { Category } from '../../entities';
import { Statement } from '../../entities/statement.entity';
import { Transaction } from '../../entities/transaction.entity';
import { hiddenRowParams, readableStatementIds, withholdDescriptors } from './document-visibility';
import { hideTotals } from './helpers/mixed-totals';
import {
  applyStatementFilters,
  applyStatementRowFilters,
  orderStatementList,
} from './statement-list-query';
import {
  EMPTY_TRANSACTION_SUMMARY,
  loadOneRowCategoryIds,
  loadTransactionSummaries,
  type StatementTransactionSummary,
} from './statement-transaction-summary';

type StatementFileAvailability = Awaited<ReturnType<FileStorageService['getFileAvailability']>>;
type StatementWithFileAvailability = Statement & {
  hasFileOnDisk?: boolean;
  hasFileInDb?: boolean;
  fileAvailability?: StatementFileAvailability;
  transactionSummary?: StatementTransactionSummary;
};
type StatementRepositoryWithOptionalQueryBuilder = Repository<Statement> & {
  createQueryBuilder?: Repository<Statement>['createQueryBuilder'];
};

function attachFileAvailability<T extends Statement>(
  statement: T,
  availability: StatementFileAvailability,
): T & StatementWithFileAvailability {
  const statementWithAvailability = statement as T & StatementWithFileAvailability;
  statementWithAvailability.hasFileOnDisk = availability.onDisk;
  statementWithAvailability.hasFileInDb = availability.inDb;
  statementWithAvailability.fileAvailability = availability;
  return statementWithAvailability;
}

/**
 * Reading documents: the list (filtered, sorted, paged, with what it says
 * about each statement's rows) and one document with its rows. Each carries
 * where its file can be read from.
 */
@Injectable()
export class StatementListService {
  constructor(
    @InjectRepository(Statement)
    private readonly statementRepository: Repository<Statement>,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    @InjectRepository(Category)
    private readonly categoryRepository: Repository<Category>,
    private readonly fileStorageService: FileStorageService,
  ) {}

  async list(
    workspaceId: string,
    filters: StatementsQuery = {},
    viewerMemberId: string | null = null,
  ): Promise<{
    data: Statement[];
    total: number;
    page: number;
    limit: number;
  }> {
    const page = filters.page;
    const limit = filters.limit ?? (page ? 20 : undefined);
    // Read once: the filters below and the file names withheld after them use the same answer.
    const hidden = await hiddenRowParams(this.statementRepository, workspaceId, viewerMemberId);
    const qb = this.statementRepository
      .createQueryBuilder('statement')
      .leftJoinAndSelect('statement.user', 'user')
      .leftJoinAndSelect('statement.category', 'category')
      // Another member's private tags are not shown.
      .leftJoinAndSelect('statement.tags', 'tags', visibleTagSql('tags'), {
        [PRIVACY_VIEWER_PARAM]: viewerMemberId,
      })
      .where('statement.deletedAt IS NULL')
      .andWhere('statement.workspaceId = :workspaceId', { workspaceId })
      .setParameters(hidden)
      .orderBy('statement.createdAt', 'DESC');

    if (page && limit) {
      qb.skip((page - 1) * limit).take(limit);
    } else if (!page && limit) {
      qb.take(limit);
    }

    applyStatementFilters(qb, filters, await clockDate(this.statementRepository, workspaceId));
    const categoryIds =
      filters.categoryId && !['uncategorized', 'none'].includes(filters.categoryId)
        ? await this.categoryWithDescendants(workspaceId, filters.categoryId)
        : null;
    applyStatementRowFilters(qb, filters, this.transactionRepository, workspaceId, categoryIds);
    orderStatementList(qb, filters.groupBy);

    const [dataRaw, totalCount] = await qb.getManyAndCount();
    const transactionSummaries = await loadTransactionSummaries(
      this.transactionRepository,
      workspaceId,
      dataRaw.map(statement => statement.id),
      viewerMemberId,
    );
    await this.showOneRowCategories(workspaceId, dataRaw, viewerMemberId);
    const data = await Promise.all(
      dataRaw.map(async st => {
        const availability = await this.fileStorageService.getFileAvailability(st);
        const statement = attachFileAvailability(st, availability);
        statement.transactionSummary = transactionSummaries.get(st.id) ?? EMPTY_TRANSACTION_SUMMARY;
        // Amounts of different currencies are no total. The stored one is left as it is.
        if (statement.transactionSummary.mixedCurrencies) {
          hideTotals(statement);
        }
        return statement;
      }),
    );

    await withholdDescriptors(this.statementRepository, workspaceId, data, viewerMemberId, hidden);
    const total = page ? totalCount : data.length;

    return {
      data,
      total,
      page: page ?? 1,
      limit: limit ?? total,
    };
  }

  /** A statement of one row shows that row's category, not the one stored on it when it was made. */
  private async showOneRowCategories(
    workspaceId: string,
    statements: Statement[],
    viewerMemberId: string | null,
  ): Promise<void> {
    const rowCategoryIds = await loadOneRowCategoryIds(
      this.transactionRepository,
      workspaceId,
      statements.map(statement => statement.id),
      viewerMemberId,
    );
    const ids = [...new Set([...rowCategoryIds.values()].filter((id): id is string => !!id))];
    const found = ids.length
      ? await this.categoryRepository.find({ where: { workspaceId, id: In(ids) } })
      : [];
    const byId = new Map(found.map(category => [category.id, category]));
    for (const statement of statements) {
      if (!rowCategoryIds.has(statement.id)) continue;
      const category = byId.get(rowCategoryIds.get(statement.id) ?? '') ?? null;
      statement.categoryId = category?.id ?? null;
      statement.category = category;
    }
  }

  /** The category and every category below it, within the workspace. */
  private async categoryWithDescendants(
    workspaceId: string,
    categoryId: string,
  ): Promise<string[]> {
    const categories = await this.categoryRepository.find({
      where: { workspaceId },
      select: { id: true, parentId: true },
    });
    const ids = [categoryId];
    for (let index = 0; index < ids.length; index++) {
      for (const category of categories) {
        if (category.parentId === ids[index] && !ids.includes(category.id)) ids.push(category.id);
      }
    }
    return ids;
  }

  async findOne(id: string, workspaceId: string): Promise<Statement> {
    const statementRepository = this
      .statementRepository as StatementRepositoryWithOptionalQueryBuilder;

    if (typeof statementRepository.createQueryBuilder !== 'function') {
      const statement = await this.statementRepository.findOne({
        where: { id, workspaceId },
        relations: {
          transactions: true,
          user: true,
        },
      });

      if (!statement) {
        throw new NotFoundException(appError('STATEMENT_NOT_FOUND'));
      }

      const availability = await this.fileStorageService.getFileAvailability(statement);
      attachFileAvailability(statement, availability);

      return statement;
    }

    const qb = statementRepository
      .createQueryBuilder('statement')
      .leftJoinAndSelect('statement.transactions', 'transactions')
      .leftJoinAndSelect('statement.user', 'owner')
      .where('statement.id = :id', { id })
      .andWhere('statement.workspaceId = :workspaceId', { workspaceId });

    const statement = await qb.getOne();

    if (!statement) {
      throw new NotFoundException(appError('STATEMENT_NOT_FOUND'));
    }

    const availability = await this.fileStorageService.getFileAvailability(statement);
    attachFileAvailability(statement, availability);

    return statement;
  }

  /** `findOne` for a file: a document with a row only another member can read is not there. */
  async findReadable(id: string, workspaceId: string, viewerMemberId: string | null) {
    const [readable] = await this.readable([{ id }], workspaceId, viewerMemberId);
    if (!readable) {
      throw new NotFoundException(appError('STATEMENT_NOT_FOUND'));
    }
    return this.findOne(id, workspaceId);
  }

  /** Takes the descriptors off those of these the viewer may not read the file of. */
  withhold(statements: Statement[], workspaceId: string, viewerMemberId: string | null) {
    return withholdDescriptors(this.statementRepository, workspaceId, statements, viewerMemberId);
  }

  /** The documents of these the viewer may take the file of. */
  async readable<T extends { id: string }>(
    documents: T[],
    workspaceId: string,
    viewerMemberId: string | null,
  ): Promise<T[]> {
    const ids = await readableStatementIds(
      this.statementRepository,
      workspaceId,
      documents.map(document => document.id),
      viewerMemberId,
    );
    return documents.filter(document => ids.has(document.id));
  }
}
