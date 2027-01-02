import { BadRequestException, Controller, Delete, Patch } from '@nestjs/common';
import { ApiOperation, ApiResponse } from '@nestjs/swagger';
import { WorkspaceId, WorkspaceMemberId } from '../../common/decorators/workspace.decorator';
import { WorkspaceAuth } from '../../common/decorators/workspace-auth.decorator';
import { SchemaBody } from '../../common/effect/schema-body';
import { SchemaParams } from '../../common/effect/schema-query';
import { SchemaResponse } from '../../common/effect/schema-response';
import { withoutNulls } from '../../common/effect/without-nulls';
import { Permission } from '../../common/enums/permissions.enum';
import { appError } from '../../common/errors/app-error';
import { ReceiptParams, ReceiptRecordUpdate, UpdateReceiptLocationBody } from '../../contracts';
import type { User } from '../../entities';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ReceiptLocationService } from './services/receipt-location.service';
import { ReceiptMatchService } from './services/receipt-match.service';

/** Where a receipt was bought: a point the user picks, or back to the automatic one. */
@Controller('receipts')
export class ReceiptLocationController {
  constructor(
    private readonly locationService: ReceiptLocationService,
    private readonly receiptMatchService: ReceiptMatchService,
  ) {}

  @Patch(':id/location')
  @WorkspaceAuth(Permission.STATEMENT_EDIT)
  @ApiOperation({ summary: 'Pin the receipt to a point chosen by the user' })
  @ApiResponse({
    status: 200,
    description: 'Receipt with location source "manual", or "place" when a shop was picked',
  })
  @ApiResponse({ status: 400, description: 'Receipt not found or coordinates out of range' })
  @SchemaResponse(ReceiptRecordUpdate)
  async setLocation(
    @SchemaParams(ReceiptParams) { id }: ReceiptParams,
    @WorkspaceId() workspaceId: string,
    @SchemaBody(UpdateReceiptLocationBody) dto: UpdateReceiptLocationBody,
    @CurrentUser() user: User,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    const receipt = await this.locationService.setManual(
      id,
      workspaceId,
      withoutNulls(dto),
      user.id,
    );
    if (!receipt) {
      throw new BadRequestException(appError('RECEIPT_NOT_FOUND'));
    }
    return this.receiptMatchService.seenBy(receipt, selfMemberId);
  }

  @Delete(':id/location')
  @WorkspaceAuth(Permission.STATEMENT_EDIT)
  @ApiOperation({
    summary: 'Drop the manual point and recompute it from the merchant address or photo',
  })
  @ApiResponse({ status: 200, description: 'Receipt with the automatically resolved location' })
  @ApiResponse({ status: 400, description: 'Receipt not found' })
  @SchemaResponse(ReceiptRecordUpdate)
  async resetLocation(
    @SchemaParams(ReceiptParams) { id }: ReceiptParams,
    @WorkspaceId() workspaceId: string,
    @CurrentUser() user: User,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    const receipt = await this.locationService.resetToAuto(id, workspaceId, user.id);
    if (!receipt) {
      throw new BadRequestException(appError('RECEIPT_NOT_FOUND'));
    }
    return this.receiptMatchService.seenBy(receipt, selfMemberId);
  }
}
