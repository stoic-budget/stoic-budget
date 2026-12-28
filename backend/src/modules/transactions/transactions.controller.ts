import {
  BadRequestException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { WorkspaceId, WorkspaceMemberId } from '../../common/decorators/workspace.decorator';
import { WorkspaceAuth } from '../../common/decorators/workspace-auth.decorator';
import { SchemaBody } from '../../common/effect/schema-body';
import { SchemaParams, SchemaQuery } from '../../common/effect/schema-query';
import { SchemaResponse } from '../../common/effect/schema-response';
import { Permission } from '../../common/enums/permissions.enum';
import { appError } from '../../common/errors/app-error';
import type { AuthenticatedRequest } from '../../common/interfaces/authenticated-request.interface';
import { parseOwnerFilter } from '../../common/utils/transaction-owner.util';
import { redactPrivateRows } from '../../common/utils/transaction-privacy.util';
import type { BulkUpdateItemInput } from '../../contracts';
import {
  BulkUpdateRequestBody,
  DuplicateDetectQuery,
  DuplicateGroups,
  SplitTransactionBody,
  TransactionListPage,
  TransactionListQuery,
  TransactionParams,
  TransactionsOverview,
  TransactionsOverviewQuery,
  TransactionTotals,
  TransactionTotalsQuery,
  UpdateTransactionBody,
} from '../../contracts';
import {
  TransactionRecord,
  TransactionRecordList,
} from '../../contracts/transactions/transaction-record';
import { Transaction } from '../../entities/transaction.entity';
import type { User } from '../../entities/user.entity';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { withoutHeldConfirms } from './helpers/held-statement';
import { withSettlesBill } from './helpers/settles-bill';
import { CrossStatementDeduplicationService } from './services/cross-statement-deduplication.service';
import { ListedRowBudgetsService } from './services/listed-row-budgets.service';
import { TransactionTotalsService } from './services/transaction-totals.service';
import { TransactionsOverviewService } from './services/transactions-overview.service';
import { listFiltersFromQuery } from './transaction-list-filters';
import { TransactionsService } from './transactions.service';

@Controller('transactions')
export class TransactionsController {
  constructor(
    private readonly transactionsService: TransactionsService,
    private readonly deduplicationService: CrossStatementDeduplicationService,
    private readonly overviewService: TransactionsOverviewService,
    private readonly totalsService: TransactionTotalsService,
    private readonly rowBudgets: ListedRowBudgetsService,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
  ) {}

  @Get()
  @WorkspaceAuth(Permission.TRANSACTION_VIEW)
  @SchemaResponse(TransactionListPage)
  async findAll(
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
    @SchemaQuery(TransactionListQuery) query: TransactionListQuery,
    @Req() request: AuthenticatedRequest,
  ) {
    const result = await this.transactionsService.findAll(
      workspaceId,
      listFiltersFromQuery(query, selfMemberId),
      selfMemberId,
    );

    const listed =
      query.running_balance === '1'
        ? await this.overviewService.withLedger(workspaceId, result.data)
        : result.data;
    const data = await this.rowBudgets.withBudgets(workspaceId, listed, {
      ...request,
      user,
    });

    // Include 'items' field for backward compatibility
    return { ...result, data, items: data };
  }

  /** Rows and totals of a filter (or of ticked rows), counted as the rest of the app counts. */
  @Get('totals')
  @WorkspaceAuth(Permission.TRANSACTION_VIEW)
  @SchemaResponse(TransactionTotals)
  async totals(
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
    @SchemaQuery(TransactionTotalsQuery) query: TransactionTotalsQuery,
  ) {
    return this.totalsService.totals(
      workspaceId,
      listFiltersFromQuery(query, selfMemberId),
      selfMemberId,
      query.ids,
    );
  }

  @Get('overview')
  @WorkspaceAuth(Permission.TRANSACTION_VIEW)
  @SchemaResponse(TransactionsOverview)
  async overview(
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
    @SchemaQuery(TransactionsOverviewQuery) query: TransactionsOverviewQuery,
  ) {
    return this.overviewService.getOverview(
      workspaceId,
      {
        dateFrom: query.dateFrom ? new Date(query.dateFrom) : undefined,
        dateTo: query.dateTo ? new Date(query.dateTo) : undefined,
        convertTo: query.convertTo,
        owner: parseOwnerFilter(query.owner, selfMemberId),
      },
      selfMemberId,
    );
  }

  @Get(':id')
  @WorkspaceAuth(Permission.TRANSACTION_VIEW)
  @SchemaResponse(TransactionRecord)
  async findOne(
    @SchemaParams(TransactionParams) { id }: TransactionParams,
    @CurrentUser() _user: User,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    const row = await this.transactionsService.findOneFor(id, workspaceId, selfMemberId);
    return withSettlesBill(this.transactionRepository, row);
  }

  @Put(':id')
  @WorkspaceAuth(Permission.TRANSACTION_EDIT)
  @SchemaResponse(TransactionRecord)
  async update(
    @SchemaParams(TransactionParams) { id }: TransactionParams,
    @SchemaBody(UpdateTransactionBody) updateDto: UpdateTransactionBody,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    await this.transactionsService.update(id, workspaceId, user.id, updateDto, null, selfMemberId);
    // Read back as stored, and as redacted as the list shows someone else's private row.
    return this.transactionsService.findOneFor(id, workspaceId, selfMemberId);
  }

  @Get(':id/split')
  @WorkspaceAuth(Permission.TRANSACTION_VIEW)
  @SchemaResponse(TransactionRecordList)
  async getSplitParts(
    @SchemaParams(TransactionParams) { id }: TransactionParams,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    return redactPrivateRows(
      await this.transactionsService.getSplitParts(id, workspaceId),
      selfMemberId,
    );
  }

  // No @Audit here: TransactionsService.split writes its own richer audit event
  // (operation/splitGroupId/counts in meta). Stacking the decorator would double-log.
  @Post(':id/split')
  @HttpCode(HttpStatus.OK)
  @WorkspaceAuth(Permission.TRANSACTION_EDIT)
  @SchemaResponse(TransactionRecordList)
  async split(
    @SchemaParams(TransactionParams) { id }: TransactionParams,
    @SchemaBody(SplitTransactionBody) splitDto: SplitTransactionBody,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    await this.transactionsService.split(id, workspaceId, user.id, splitDto);
    // The parts as stored, with their relations: the same answer as GET :id/split.
    return this.getSplitParts({ id }, workspaceId, selfMemberId);
  }

  // No @Audit here: see the note on split() above — unsplit audits itself too.
  @Post(':id/unsplit')
  @HttpCode(HttpStatus.OK)
  @WorkspaceAuth(Permission.TRANSACTION_EDIT)
  @SchemaResponse(TransactionRecord)
  async unsplit(
    @SchemaParams(TransactionParams) { id }: TransactionParams,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    const merged = await this.transactionsService.unsplit(id, workspaceId, user.id);
    return this.transactionsService.findOneFor(merged.id, workspaceId, selfMemberId);
  }

  @Post('bulk-update')
  @HttpCode(HttpStatus.OK)
  @WorkspaceAuth(Permission.TRANSACTION_BULK_UPDATE)
  @SchemaResponse(TransactionRecordList)
  async bulkUpdate(
    @SchemaBody(BulkUpdateRequestBody) body: BulkUpdateRequestBody,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    // Support both {items} and {ids, updates} formats for backward compatibility
    let items: BulkUpdateItemInput[];

    if (body.items) {
      items = body.items;
    } else if (body.ids && body.updates) {
      const updates = body.updates;
      items = body.ids.map(id => ({ id, updates }));
    } else {
      // BadRequestException, not Error: a plain Error leaves the exception
      // filter with nothing to map and the client gets a 500 for bad input.
      throw new BadRequestException(appError('TRANSACTION_BULK_UPDATE_FORMAT'));
    }

    // A row of a statement held for a check keeps the rest of the edit, as in Review (#1770).
    items = await withoutHeldConfirms(
      this.transactionRepository.manager,
      workspaceId,
      items,
      selfMemberId,
    );
    const updated = await this.transactionsService.bulkUpdate(
      workspaceId,
      user.id,
      items,
      selfMemberId,
    );
    // Each row read back as stored, redacted for whoever does not own it.
    return Promise.all(
      updated.map(row => this.transactionsService.findOneFor(row.id, workspaceId, selfMemberId)),
    );
  }

  @Get('duplicates/detect')
  @WorkspaceAuth(Permission.TRANSACTION_VIEW)
  @SchemaResponse(DuplicateGroups)
  async detectDuplicates(
    @CurrentUser() _user: User,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
    @SchemaQuery(DuplicateDetectQuery) query: DuplicateDetectQuery,
  ) {
    const duplicateGroups = await this.deduplicationService.findDuplicates(
      workspaceId,
      query.statement_id,
      query.threshold ?? 0.85,
      selfMemberId,
    );

    return {
      totalGroups: duplicateGroups.length,
      groups: duplicateGroups.map(group => ({
        master: {
          id: group.master.id,
          date: group.master.transactionDate,
          amount: group.master.debit || group.master.credit || group.master.amount,
          counterparty: group.master.counterpartyName,
          purpose: group.master.paymentPurpose,
          statementId: group.master.statementId,
        },
        duplicates: group.duplicates.map(d => ({
          id: d.transaction.id,
          date: d.transaction.transactionDate,
          amount: d.transaction.debit || d.transaction.credit || d.transaction.amount,
          counterparty: d.transaction.counterpartyName,
          purpose: d.transaction.paymentPurpose,
          statementId: d.transaction.statementId,
          similarity: d.similarity,
          matchType: d.matchType,
          matchedFields: d.matchedFields,
        })),
        confidence: group.confidence,
      })),
    };
  }
}
