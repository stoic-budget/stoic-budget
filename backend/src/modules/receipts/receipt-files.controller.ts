import { Controller, Get, Res } from '@nestjs/common';
import { ApiOperation } from '@nestjs/swagger';
import type { Response } from 'express';
import { WorkspaceId, WorkspaceMemberId } from '../../common/decorators/workspace.decorator';
import { WorkspaceAuth } from '../../common/decorators/workspace-auth.decorator';
import { SchemaParams, SchemaQuery } from '../../common/effect/schema-query';
import { Permission } from '../../common/enums/permissions.enum';
import { ReceiptParams, ReceiptThumbnailQuery } from '../../contracts';
import { sendReceiptFile, sendReceiptThumbnail } from './receipt-file-response';
import { ReceiptsService } from './receipts.service';
import { ReceiptDocumentsService } from './services/receipt-documents.service';

/**
 * A receipt's file and its picture. A receipt with a row only another member
 * can read is not there for the viewer: it answers as a missing one.
 */
@Controller('receipts')
export class ReceiptFilesController {
  constructor(
    private readonly receiptsService: ReceiptsService,
    private readonly documentsService: ReceiptDocumentsService,
  ) {}

  @Get(':id/thumbnail')
  @WorkspaceAuth(Permission.STATEMENT_VIEW)
  @ApiOperation({ summary: 'Get receipt thumbnail' })
  async getThumbnail(
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() viewerMemberId: string | null,
    @SchemaParams(ReceiptParams) { id }: ReceiptParams,
    @SchemaQuery(ReceiptThumbnailQuery) { width }: ReceiptThumbnailQuery,
    @Res() res: Response,
  ) {
    const thumbnail = await this.documentsService.thumbnail(id, workspaceId, width, viewerMemberId);
    return sendReceiptThumbnail(res, thumbnail);
  }

  @Get(':id/file')
  @WorkspaceAuth(Permission.STATEMENT_VIEW)
  async getFile(
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() viewerMemberId: string | null,
    @SchemaParams(ReceiptParams) { id }: ReceiptParams,
    @Res() res: Response,
  ) {
    const readable = await this.documentsService.isReadable(id, workspaceId, viewerMemberId);
    const payload = readable ? await this.receiptsService.getFilePayload(id, workspaceId) : null;
    return sendReceiptFile(res, payload);
  }
}
