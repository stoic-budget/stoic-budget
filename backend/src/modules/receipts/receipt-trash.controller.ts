import { Controller, Delete, Get, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import { ApiOperation } from '@nestjs/swagger';
import { WorkspaceId, WorkspaceMemberId } from '../../common/decorators/workspace.decorator';
import { WorkspaceAuth } from '../../common/decorators/workspace-auth.decorator';
import { SchemaParams, SchemaQuery } from '../../common/effect/schema-query';
import { SchemaResponse } from '../../common/effect/schema-response';
import { Permission } from '../../common/enums/permissions.enum';
import type { AuthenticatedRequest } from '../../common/interfaces/authenticated-request.interface';
import {
  ReceiptParams,
  ReceiptRestoreResult,
  ReceiptTrashEmptied,
  ReceiptTrashPage,
  ReceiptTrashQuery,
} from '../../contracts';
import type { User } from '../../entities';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ReceiptPurgeService } from './services/receipt-purge.service';
import { ReceiptRestoreService } from './services/receipt-restore.service';
import { ReceiptTrashListService } from './services/receipt-trash-list.service';

/** Listed before `ReceiptsController` in the module: `trash` must not be read as an `:id`. */
@Controller('receipts')
export class ReceiptTrashController {
  constructor(
    private readonly trashList: ReceiptTrashListService,
    private readonly restoreService: ReceiptRestoreService,
    private readonly purgeService: ReceiptPurgeService,
  ) {}

  @Get('trash')
  @WorkspaceAuth(Permission.STATEMENT_VIEW)
  @ApiOperation({ summary: 'List the receipts in the trash' })
  @SchemaResponse(ReceiptTrashPage)
  async list(
    @WorkspaceId() workspaceId: string,
    @SchemaQuery(ReceiptTrashQuery) query: ReceiptTrashQuery,
    @WorkspaceMemberId() viewerMemberId: string | null,
  ) {
    return this.trashList.list(workspaceId, query, viewerMemberId);
  }

  @Delete('trash')
  @WorkspaceAuth(Permission.STATEMENT_EDIT)
  @ApiOperation({ summary: 'Empty the receipt trash: delete every trashed receipt for good' })
  @SchemaResponse(ReceiptTrashEmptied)
  async empty(@WorkspaceId() workspaceId: string, @CurrentUser() user: User) {
    return { purged: await this.purgeService.purgeAll(workspaceId, user.id) };
  }

  @Delete('trash/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @WorkspaceAuth(Permission.STATEMENT_EDIT)
  @ApiOperation({ summary: 'Delete a trashed receipt for good' })
  async purge(
    @SchemaParams(ReceiptParams) { id }: ReceiptParams,
    @WorkspaceId() workspaceId: string,
    @CurrentUser() user: User,
  ) {
    await this.purgeService.purge(id, workspaceId, user.id);
  }

  @Post(':id/restore')
  @HttpCode(HttpStatus.OK)
  @WorkspaceAuth(Permission.STATEMENT_EDIT)
  @ApiOperation({ summary: 'Bring a receipt back from the trash, with its expense when it can' })
  @SchemaResponse(ReceiptRestoreResult)
  async restore(
    @SchemaParams(ReceiptParams) { id }: ReceiptParams,
    @WorkspaceId() workspaceId: string,
    @CurrentUser() user: User,
    @Req() { apiKey }: AuthenticatedRequest,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    return this.restoreService.restore(id, workspaceId, user.id, apiKey, selfMemberId);
  }
}
