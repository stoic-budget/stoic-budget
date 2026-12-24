import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { Category } from '../../entities/category.entity';
import { Payable, PayableDirection } from '../../entities/payable.entity';
import { Receipt } from '../../entities/receipt.entity';
import { Statement } from '../../entities/statement.entity';
import { Transaction } from '../../entities/transaction.entity';
import { PayPeriodService } from '../pay-period/pay-period.service';
import {
  fileWithheld,
  hiddenRowParams,
  statementHoldsHiddenRowSql,
  withholdDescriptors,
} from '../statements/document-visibility';
import { type DocumentFile, documentFile, documentHref, findScanReceipts } from './document-href';
import { type SearchResultTransaction, searchTransactions } from './transaction-search';

export type SearchResultKind = 'transaction' | 'statement' | 'payable' | 'receivable' | 'category';

export interface SearchResult {
  kind: SearchResultKind;
  id: string;
  title: string;
  subtitle: string | null;
  href: string;
  /** What holding Space over the result previews; null when there is no file to show. */
  document: DocumentFile | null;
  /** A found row's day, amount and account; null for every other kind. */
  transaction: SearchResultTransaction | null;
}

export interface SearchResponse {
  query: string;
  results: SearchResult[];
}

/** Per-kind cap, so one noisy source can't crowd out the others. */
const PER_KIND_LIMIT = 5;
/** Shorter needles match nearly everything and make the query pointless. */
const MIN_QUERY_LENGTH = 2;

@Injectable()
export class SearchService {
  constructor(
    @InjectRepository(Transaction)
    private readonly transactionRepo: Repository<Transaction>,
    @InjectRepository(Statement)
    private readonly statementRepo: Repository<Statement>,
    @InjectRepository(Payable)
    private readonly payableRepo: Repository<Payable>,
    @InjectRepository(Category)
    private readonly categoryRepo: Repository<Category>,
    @InjectRepository(Receipt)
    private readonly receiptRepo: Repository<Receipt>,
    @Optional() private readonly payPeriods?: PayPeriodService,
  ) {}

  async search(
    workspaceId: string,
    rawQuery: string,
    viewerMemberId: string | null = null,
  ): Promise<SearchResponse> {
    const query = (rawQuery ?? '').trim();
    if (query.length < MIN_QUERY_LENGTH) {
      return { query, results: [] };
    }

    // Backslash is LIKE's default escape: "100%" means that text, not "anything after 100".
    const needle = `%${query.toLowerCase().replace(/[\\%_]/g, char => `\\${char}`)}%`;

    const [transactions, statements, payables, categories] = await Promise.all([
      this.searchTransactions(workspaceId, needle, viewerMemberId),
      this.searchStatements(workspaceId, needle, viewerMemberId),
      this.searchPayables(workspaceId, needle),
      this.searchCategories(workspaceId, needle),
    ]);

    return { query, results: [...transactions, ...statements, ...payables, ...categories] };
  }

  private async searchTransactions(
    workspaceId: string,
    needle: string,
    viewerMemberId: string | null,
  ): Promise<SearchResult[]> {
    const deps = {
      transactionRepo: this.transactionRepo,
      statementRepo: this.statementRepo,
      receiptRepo: this.receiptRepo,
      payPeriod: async () => this.payPeriods?.contextFor(workspaceId),
    };
    const hits = await searchTransactions(
      deps,
      workspaceId,
      needle,
      PER_KIND_LIMIT,
      viewerMemberId,
    );
    return hits.map(hit => ({ kind: 'transaction' as const, ...hit }));
  }

  private async searchStatements(
    workspaceId: string,
    needle: string,
    viewerMemberId: string | null,
  ): Promise<SearchResult[]> {
    const rows = await this.statementRepo
      .createQueryBuilder('s')
      .where('s.workspaceId = :workspaceId', { workspaceId })
      .andWhere('s.deletedAt IS NULL')
      .andWhere('LOWER(s.fileName) LIKE :needle', { needle })
      // Matching on the name of a document this viewer may not read would give it away.
      .andWhere(
        `NOT ${statementHoldsHiddenRowSql('s')}`,
        await hiddenRowParams(this.statementRepo, workspaceId, viewerMemberId),
      )
      .orderBy('s.createdAt', 'DESC')
      .take(PER_KIND_LIMIT)
      .getMany();

    return this.toStatementResults(workspaceId, rows, viewerMemberId);
  }

  /** Latest uploads, newest first — what the search panel shows before anything is typed. */
  async recent(workspaceId: string, viewerMemberId: string | null): Promise<SearchResponse> {
    const rows = await this.statementRepo
      .createQueryBuilder('s')
      .where('s.workspaceId = :workspaceId', { workspaceId })
      .andWhere('s.deletedAt IS NULL')
      .orderBy('s.createdAt', 'DESC')
      .take(PER_KIND_LIMIT)
      .getMany();

    return { query: '', results: await this.toStatementResults(workspaceId, rows, viewerMemberId) };
  }

  private async toStatementResults(
    workspaceId: string,
    rows: Statement[],
    viewerMemberId: string | null,
  ): Promise<SearchResult[]> {
    await withholdDescriptors(this.statementRepo, workspaceId, rows, viewerMemberId);
    const receipts = await findScanReceipts(this.receiptRepo, workspaceId, rows);
    return rows.map(row => ({
      kind: 'statement' as const,
      id: row.id,
      title: row.fileName,
      // 'other' is the stored word for "no parser knows this bank", not a name.
      subtitle: row.bankName === 'other' ? null : row.bankName,
      href: documentHref(row, receipts),
      document: fileWithheld(row) ? null : documentFile(row, receipts),
      transaction: null,
    }));
  }

  private async searchPayables(workspaceId: string, needle: string): Promise<SearchResult[]> {
    const rows = await this.payableRepo
      .createQueryBuilder('p')
      .where('p.workspaceId = :workspaceId', { workspaceId })
      .andWhere('p.deletedAt IS NULL')
      .andWhere("(LOWER(p.vendor) LIKE :needle OR LOWER(COALESCE(p.comment, '')) LIKE :needle)", {
        needle,
      })
      .orderBy('p.dueDate', 'ASC', 'NULLS LAST')
      .take(PER_KIND_LIMIT)
      .getMany();

    return rows.map(row => {
      const isReceivable = row.direction === PayableDirection.RECEIVABLE;
      return {
        kind: (isReceivable ? 'receivable' : 'payable') as SearchResultKind,
        id: row.id,
        title: row.vendor,
        subtitle: row.comment ?? null,
        href: isReceivable ? '/statements/receive' : '/statements/pay',
        document: null,
        transaction: null,
      };
    });
  }

  private async searchCategories(workspaceId: string, needle: string): Promise<SearchResult[]> {
    const rows = await this.categoryRepo
      .createQueryBuilder('c')
      .where('c.workspaceId = :workspaceId', { workspaceId })
      .andWhere('LOWER(c.name) LIKE :needle', { needle })
      .orderBy('c.name', 'ASC')
      .take(PER_KIND_LIMIT)
      .getMany();

    return rows.map(row => ({
      kind: 'category' as const,
      id: row.id,
      title: row.name,
      subtitle: null,
      href: '/categories',
      document: null,
      transaction: null,
    }));
  }
}
