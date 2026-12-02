import { Controller, Get, Put } from '@nestjs/common';
import { WorkspaceId, WorkspaceMemberId } from '../../common/decorators/workspace.decorator';
import { WorkspaceAuth } from '../../common/decorators/workspace-auth.decorator';
import { SchemaBody } from '../../common/effect/schema-body';
import { SchemaParams } from '../../common/effect/schema-query';
import { SchemaResponse } from '../../common/effect/schema-response';
import { Permission } from '../../common/enums/permissions.enum';
import { SetTransactionTagsBody, StorageTagList, TransactionParams } from '../../contracts';
import { EntityType } from '../../entities/audit-event.entity';
import { Audit } from '../audit/decorators/audit.decorator';
import { TransactionTagsService } from './services/transaction-tags.service';

/** The tags on one row, as the viewer may see them (see TransactionTagsService). */
@Controller('transactions')
export class TransactionTagsController {
  constructor(private readonly transactionTagsService: TransactionTagsService) {}

  @Get(':id/tags')
  @WorkspaceAuth(Permission.TRANSACTION_VIEW)
  @SchemaResponse(StorageTagList)
  async getTags(
    @SchemaParams(TransactionParams) { id }: TransactionParams,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    return this.transactionTagsService.getTags(id, workspaceId, selfMemberId);
  }

  @Put(':id/tags')
  @WorkspaceAuth(Permission.TRANSACTION_EDIT)
  @Audit({ entityType: EntityType.TRANSACTION, includeDiff: true })
  @SchemaResponse(StorageTagList)
  async setTags(
    @SchemaParams(TransactionParams) { id }: TransactionParams,
    @SchemaBody(SetTransactionTagsBody) dto: SetTransactionTagsBody,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    return this.transactionTagsService.setTags(id, workspaceId, dto.tagIds, selfMemberId);
  }
}
