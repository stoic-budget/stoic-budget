import {
  BadRequestException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Post,
  Req,
  UploadedFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { InjectDataSource } from '@nestjs/typeorm';
import { memoryStorage } from 'multer';
import { DataSource } from 'typeorm';
import { ApiKeyAllowed } from '../../common/decorators/api-key-allowed.decorator';
import { WorkspaceId } from '../../common/decorators/workspace.decorator';
import { SchemaBody } from '../../common/effect/schema-body';
import { SchemaParams } from '../../common/effect/schema-query';
import { SchemaResponse } from '../../common/effect/schema-response';
import { appError } from '../../common/errors/app-error';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { WorkspaceContextGuard } from '../../common/guards/workspace-context.guard';
import type { AuthenticatedRequest } from '../../common/interfaces/authenticated-request.interface';
import {
  AppImportForm,
  AppImportResult,
  BrokerStatementTable,
  EntityImportBatchParams,
  EntityImportResult,
  EntityImportUndone,
  ImportSuggestion,
  ReplaceableStatement,
  ReplaceableStatementParams,
  RunEntityImportBody,
  SuggestImportBody,
} from '../../contracts';
import type { User } from '../../entities/user.entity';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AppImportService } from './apps/app-import.service';
import { brokerStatementTable } from './broker/broker-statement';
import { EntityImportService } from './entity-import.service';
import { replaceableStatement } from './helpers/import-replace';
import { ImportSuggestService } from './import-suggest.service';

/** A YNAB plan and register, say: a handful of files is plenty. */
const APP_FILES_MAX = 6;

/** Spreadsheet rows → payables, subscriptions, invoices, budgets or a statement. */
@Controller('entity-imports')
@UseGuards(JwtAuthGuard, WorkspaceContextGuard)
export class EntityImportsController {
  constructor(
    private readonly entityImport: EntityImportService,
    private readonly suggest: ImportSuggestService,
    private readonly appImport: AppImportService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  @Post('suggest')
  @SchemaResponse(ImportSuggestion)
  suggestTarget(@SchemaBody(SuggestImportBody) dto: SuggestImportBody) {
    return this.suggest.suggest(dto);
  }

  @Post()
  // Scoped keys are let through: the service checks the scope the target needs.
  @ApiKeyAllowed()
  @SchemaResponse(EntityImportResult)
  run(
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
    @SchemaBody(RunEntityImportBody) dto: RunEntityImportBody,
    @Req() req: AuthenticatedRequest,
  ) {
    // Which scope a key needs depends on the target, so the service checks it.
    return this.entityImport.run(user.id, workspaceId, dto, req.apiKey);
  }

  /** Exports of another budgeting app: a dry run, or the import as one batch. */
  @Post('apps')
  @ApiKeyAllowed()
  @UseInterceptors(
    FilesInterceptor('files', APP_FILES_MAX, {
      storage: memoryStorage(),
      limits: { fileSize: 10 * 1024 * 1024, files: APP_FILES_MAX },
    }),
  )
  @SchemaResponse(AppImportResult)
  runApps(
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
    // `unknown`, not `Express.Multer.File[]`: decorator metadata cannot name a type-only namespace.
    @UploadedFiles() files: unknown,
    @SchemaBody(AppImportForm) form: AppImportForm,
    @Req() req: AuthenticatedRequest,
  ) {
    const uploads = (Array.isArray(files) ? files : []).map(
      (file: { originalname?: string; buffer?: Buffer }) => ({
        fileName: String(file.originalname ?? 'export.csv').slice(0, 255),
        buffer: new Uint8Array(file.buffer ?? Buffer.alloc(0)),
      }),
    );
    return this.appImport.run(user.id, workspaceId, uploads, form, req.apiKey);
  }

  /** A broker's PDF (Revolut) as the wizard's table of trades: nothing is stored. */
  @Post('broker-statement')
  @UseInterceptors(
    FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } }),
  )
  @SchemaResponse(BrokerStatementTable)
  async readBrokerStatement(
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
    @UploadedFile() file: unknown,
    @Req() req: AuthenticatedRequest,
  ) {
    // Read only for someone who may import what it reads.
    await this.entityImport.ensurePermission(user.id, workspaceId, 'trades', req.apiKey);
    const buffer = (file as { buffer?: Buffer } | undefined)?.buffer;
    if (!buffer?.length) {
      throw new BadRequestException(appError('UPLOAD_NO_FILE'));
    }
    return brokerStatementTable(new Uint8Array(buffer));
  }

  /** Asked before the columns are mapped, so nobody does that work for a refusal. */
  @Get('replaceable/:statementId')
  @SchemaResponse(ReplaceableStatement)
  async replaceable(
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
    @SchemaParams(ReplaceableStatementParams) { statementId }: ReplaceableStatementParams,
    @Req() req: AuthenticatedRequest,
  ) {
    // An API key cannot replace a statement, so it is not asked about one either.
    if (req.apiKey) {
      throw new ForbiddenException(appError('STATEMENT_EDIT_FORBIDDEN'));
    }
    await this.entityImport.ensurePermission(user.id, workspaceId, 'transactions', undefined);
    return replaceableStatement(this.dataSource.manager, workspaceId, user.id, statementId);
  }

  @Delete(':batchId')
  @ApiKeyAllowed()
  @SchemaResponse(EntityImportUndone)
  undo(
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
    @SchemaParams(EntityImportBatchParams) { batchId }: EntityImportBatchParams,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.entityImport.undo(user.id, workspaceId, batchId, req.apiKey);
  }
}
