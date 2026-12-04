import { Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { WorkspaceId, WorkspaceMemberId } from '../../common/decorators/workspace.decorator';
import { WorkspaceAuth } from '../../common/decorators/workspace-auth.decorator';
import { SchemaBody } from '../../common/effect/schema-body';
import { SchemaParams } from '../../common/effect/schema-query';
import { SchemaResponse } from '../../common/effect/schema-response';
import { Permission } from '../../common/enums/permissions.enum';
import { assertWritableRows } from '../../common/utils/private-row-writes.util';
import { redactPrivate } from '../../common/utils/transaction-privacy.util';
import {
  DuplicatesMarked,
  MarkDuplicatesBody,
  MergeDuplicatesBody,
  TransactionParams,
} from '../../contracts';
import {
  DuplicatesMerged,
  DuplicateUnmarked,
} from '../../contracts/transactions/transaction-record';
import type { User } from '../../entities/user.entity';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { CrossStatementDeduplicationService } from './services/cross-statement-deduplication.service';

/**
 * Marking, merging and unmarking duplicates. Another member's private row is
 * not found here, as it reads everywhere else (private-row-writes.util).
 * Finding them is `GET /transactions/duplicates` (TransactionsController).
 */
@Controller('transactions')
export class TransactionDuplicatesController {
  constructor(
    private readonly deduplicationService: CrossStatementDeduplicationService,
    private readonly dataSource: DataSource,
  ) {}

  @Post('duplicates/mark')
  @HttpCode(HttpStatus.OK)
  @WorkspaceAuth(Permission.TRANSACTION_EDIT)
  @SchemaResponse(DuplicatesMarked)
  async markDuplicates(
    @SchemaBody(MarkDuplicatesBody) body: MarkDuplicatesBody,
    @CurrentUser() _user: User,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    const duplicateGroups = await this.deduplicationService.findDuplicates(workspaceId);

    // Filter to only the groups specified by the client
    const groupsToMark = duplicateGroups.filter(group =>
      body.groups.some(g => g.masterId === group.master.id),
    );
    // The rows that would be flagged are the ones the server found, not the
    // ids the body names: a shared master can bring a private twin along.
    await assertWritableRows(
      this.dataSource.manager,
      workspaceId,
      [
        ...body.groups.flatMap(group => [group.masterId, ...group.duplicateIds]),
        ...groupsToMark.flatMap(group => group.duplicates.map(d => d.transaction.id)),
      ],
      selfMemberId,
    );

    const markedCount = await this.deduplicationService.markDuplicates(groupsToMark);

    return {
      success: true,
      markedCount,
    };
  }

  @Post('duplicates/merge')
  @HttpCode(HttpStatus.OK)
  @WorkspaceAuth(Permission.TRANSACTION_EDIT)
  @SchemaResponse(DuplicatesMerged)
  async mergeDuplicates(
    @SchemaBody(MergeDuplicatesBody) body: MergeDuplicatesBody,
    @CurrentUser() _user: User,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    await assertWritableRows(
      this.dataSource.manager,
      workspaceId,
      body.transactionIds,
      selfMemberId,
    );
    const master = redactPrivate(
      await this.deduplicationService.mergeDuplicates(body.transactionIds, workspaceId),
      selfMemberId,
    );

    return {
      success: true,
      master: {
        id: master.id,
        date: master.transactionDate,
        amount: master.debit || master.credit || master.amount,
        counterparty: master.counterpartyName,
      },
    };
  }

  @Post(':id/unmark-duplicate')
  @HttpCode(HttpStatus.OK)
  @WorkspaceAuth(Permission.TRANSACTION_EDIT)
  @SchemaResponse(DuplicateUnmarked)
  async unmarkDuplicate(
    @SchemaParams(TransactionParams) { id }: TransactionParams,
    @CurrentUser() _user: User,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    await assertWritableRows(this.dataSource.manager, workspaceId, [id], selfMemberId);
    const transaction = await this.deduplicationService.unmarkDuplicate(id, workspaceId);

    return {
      success: true,
      transaction: {
        id: transaction.id,
        isDuplicate: transaction.isDuplicate,
      },
    };
  }
}
