import { Controller, Get, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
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
  ReceiptTrashPage,
  ReceiptTrashQuery,
} from '../../contracts';
import type { User } from '../../entities';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ReceiptRestoreService } from './services/receipt-restore.service';
import { ReceiptTrashListService } from './services/receipt-trash-list.service';

/** Listed before `ReceiptsController` in the module: `trash` must not be read as an `:id`. */
@Controller('receipts')
export class ReceiptTrashController {
  constructor(
    private readonly trashList: ReceiptTrashListService,
    private readonly restoreService: ReceiptRestoreService,
  ) {}

  @Get('trash')
  @WorkspaceAuth(Permission.STATEMENT_VIEW)
  @ApiOperation({ summary: 'List the receipts in the trash' })
  @SchemaResponse(ReceiptTrashPage)
  async list(
    @WorkspaceId() workspaceId: string,
    @SchemaQuery(ReceiptTrashQuery) query: ReceiptTrashQuery,
  ) {
    return this.trashList.list(workspaceId, query);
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
