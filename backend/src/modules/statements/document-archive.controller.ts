import { createReadStream, promises as fs } from 'node:fs';
import { Controller, HttpCode, HttpStatus, Post, Res } from '@nestjs/common';
import { ApiOperation, ApiResponse } from '@nestjs/swagger';
import type { Response } from 'express';
import { APP_SLUG } from '../../common/brand';
import { AllowInVersion } from '../../common/decorators/allow-in-version.decorator';
import { WorkspaceId, WorkspaceMemberId } from '../../common/decorators/workspace.decorator';
import { WorkspaceAuth } from '../../common/decorators/workspace-auth.decorator';
import { SchemaBody } from '../../common/effect/schema-body';
import { Permission } from '../../common/enums/permissions.enum';
import { pipeFileStreamResponse } from '../../common/utils/stream-response.util';
import { ExportDocumentsBody } from '../../contracts';
import { DocumentArchiveService } from './document-archive.service';

@Controller('statements')
export class DocumentArchiveController {
  constructor(private readonly archives: DocumentArchiveService) {}

  /** A POST although it only reads: a selection of documents does not fit in a URL. */
  @Post('export-zip')
  @AllowInVersion()
  @HttpCode(HttpStatus.OK)
  @WorkspaceAuth(Permission.STATEMENT_VIEW)
  @ApiOperation({ summary: 'The files of chosen receipts and statements as one ZIP' })
  @ApiResponse({
    status: 200,
    description: 'The ZIP; X-Missing-Files says how many files could not be put in it',
  })
  @ApiResponse({ status: 404, description: 'None of the files could be read' })
  async exportDocuments(
    @SchemaBody(ExportDocumentsBody) body: ExportDocumentsBody,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
    @Res() res: Response,
  ) {
    const closed = new AbortController();
    res.once('close', () => closed.abort());
    // Left while the guards were still running: the event is already gone.
    if (res.destroyed) {
      return;
    }
    const built = await this.archives
      .build(workspaceId, selfMemberId, body, closed.signal)
      .catch((error: unknown) => {
        // Nobody is left to answer; the build has cleaned up after itself.
        if (closed.signal.aborted) {
          return null;
        }
        throw error;
      });
    if (!built) {
      return;
    }
    const { folder, file, missing } = built;
    // Closed while the last bytes were written: nothing is left to send it to.
    if (closed.signal.aborted) {
      await fs.rm(folder, { recursive: true, force: true });
      return;
    }
    const stream = createReadStream(file);
    res.once('close', () => {
      // A cancelled download does not end the stream, and an open file keeps its disk space.
      stream.destroy();
      void fs.rm(folder, { recursive: true, force: true });
    });
    res.setHeader('X-Missing-Files', String(missing));
    pipeFileStreamResponse(res, stream, {
      disposition: 'attachment',
      fileName: `${APP_SLUG}-documents.zip`,
      mimeType: 'application/zip',
      errorMessage: 'Failed to download the documents',
    });
  }
}
