import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Put,
  Req,
  UploadedFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { ApiOperation, ApiResponse } from '@nestjs/swagger';
import { WorkspaceId, WorkspaceMemberId } from '../../common/decorators/workspace.decorator';
import { WorkspaceAuth } from '../../common/decorators/workspace-auth.decorator';
import { SchemaBody } from '../../common/effect/schema-body';
import { SchemaParams, SchemaQuery } from '../../common/effect/schema-query';
import { SchemaResponse } from '../../common/effect/schema-response';
import { toEnum } from '../../common/effect/to-enum';
import { withoutNulls } from '../../common/effect/without-nulls';
import { Permission } from '../../common/enums/permissions.enum';
import { appError } from '../../common/errors/app-error';
import type { AuthenticatedRequest } from '../../common/interfaces/authenticated-request.interface';
import { toCaptureLocation } from '../../common/utils/capture-location.util';
import { assertReceiptFileSupported, validateFile } from '../../common/utils/file-validator.util';
import { normalizeFilename } from '../../common/utils/filename.util';
import { multerConfig } from '../../config/multer.config';
import {
  ApplyReceiptSplitBody,
  PlaceSuggestions,
  PlaceSuggestionsBody,
  ReceiptDeleteQuery,
  ReceiptDocumentsQuery,
  ReceiptListPage,
  ReceiptParams,
  ReceiptRecord,
  ReceiptRecordUpdate,
  ReceiptSplitResult,
  ReceiptSplitSuggestion,
  ReceiptsQuery,
  ReceiptTax,
  ReceiptTransactionMatches,
  ReceiptUploadResult,
  SetReceiptTaxBody,
  UpdateReceiptBody,
  UploadReceiptBody,
} from '../../contracts';
import { ReceiptDocumentsPage } from '../../contracts/receipts/receipt-documents';
import type { User } from '../../entities';
import { ReceiptStatus } from '../../entities/receipt.entity';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ReceiptsService } from './receipts.service';
import { ReceiptDocumentsService } from './services/receipt-documents.service';
import { ReceiptMatchService } from './services/receipt-match.service';
import { ReceiptPlaceSuggestionService } from './services/receipt-place-suggestion.service';
import { ReceiptSplitService } from './services/receipt-split.service';

@Controller('receipts')
export class ReceiptsController {
  constructor(
    private readonly receiptsService: ReceiptsService,
    private readonly receiptMatchService: ReceiptMatchService,
    private readonly receiptSplitService: ReceiptSplitService,
    private readonly placeSuggestionService: ReceiptPlaceSuggestionService,
    private readonly documentsService: ReceiptDocumentsService,
  ) {}

  @Post('upload')
  @HttpCode(HttpStatus.CREATED)
  @WorkspaceAuth(Permission.STATEMENT_UPLOAD)
  @UseInterceptors(FilesInterceptor('files', 5, multerConfig))
  @SchemaResponse(ReceiptUploadResult)
  async upload(
    @UploadedFiles() files: Express.Multer.File[],
    @SchemaBody(UploadReceiptBody) dto: UploadReceiptBody,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    if (!files?.length) {
      throw new BadRequestException(appError('UPLOAD_NO_FILES'));
    }

    files.forEach(file => {
      validateFile(file, { allowEInvoiceXml: true });
      assertReceiptFileSupported(file);
    });

    const receipts = await Promise.all(
      files.map(file =>
        this.receiptsService.createFromUpload({
          userId: user.id,
          workspaceId,
          files: [{ ...file, originalname: normalizeFilename(file.originalname) }],
          language: dto.language ?? undefined,
          captureLocation: toCaptureLocation(withoutNulls(dto)),
        }),
      ),
    );

    return { receipts: await this.receiptMatchService.seenAllBy(receipts, selfMemberId) };
  }

  @Post('scan')
  @HttpCode(HttpStatus.CREATED)
  @WorkspaceAuth(Permission.STATEMENT_UPLOAD)
  @UseInterceptors(FileInterceptor('file', multerConfig))
  @SchemaResponse(ReceiptRecordUpdate)
  async scan(
    @UploadedFile() file: Express.Multer.File,
    @SchemaBody(UploadReceiptBody) dto: UploadReceiptBody,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    if (!file) {
      throw new BadRequestException(appError('UPLOAD_NO_FILE'));
    }

    validateFile(file, { allowEInvoiceXml: true });
    assertReceiptFileSupported(file);

    const receipt = await this.receiptsService.createFromScan({
      userId: user.id,
      workspaceId,
      file: { ...file, originalname: normalizeFilename(file.originalname) },
      language: dto.language ?? undefined,
      captureLocation: toCaptureLocation(withoutNulls(dto)),
    });
    return this.receiptMatchService.seenBy(receipt, selfMemberId);
  }

  // POST although it only reads: the body carries where the user is, and a
  // query string would put that in access logs.
  @Post('place-suggestions')
  @HttpCode(HttpStatus.OK)
  @WorkspaceAuth(Permission.STATEMENT_EDIT)
  @ApiOperation({ summary: 'Shops near a GPS fix taken after a scan that had none' })
  @ApiResponse({
    status: 200,
    description: '{ needed: false } when the store is already known, else the candidates',
  })
  @ApiResponse({ status: 400, description: 'No receipt for this statement in the workspace' })
  @SchemaResponse(PlaceSuggestions)
  async placeSuggestions(
    @WorkspaceId() workspaceId: string,
    @SchemaBody(PlaceSuggestionsBody) dto: PlaceSuggestionsBody,
  ) {
    const suggestions = await this.placeSuggestionService.suggest(
      dto.statementId,
      workspaceId,
      withoutNulls(dto),
    );
    if (!suggestions) {
      throw new BadRequestException(appError('RECEIPT_NOT_FOUND'));
    }
    return suggestions;
  }

  @Get()
  @WorkspaceAuth(Permission.STATEMENT_VIEW)
  @SchemaResponse(ReceiptListPage)
  async findAll(
    @WorkspaceId() workspaceId: string,
    @SchemaQuery(ReceiptsQuery) query: ReceiptsQuery,
    @WorkspaceMemberId() viewerMemberId: string | null,
  ) {
    return this.receiptsService.findAll(workspaceId, query, viewerMemberId);
  }

  /** Receipts of every source as the Documents list and analytics read them. Before `:id`. */
  @Get('documents')
  @WorkspaceAuth(Permission.STATEMENT_VIEW)
  @ApiOperation({ summary: 'List receipts for the documents list' })
  @SchemaResponse(ReceiptDocumentsPage)
  async listDocuments(
    @WorkspaceId() workspaceId: string,
    @SchemaQuery(ReceiptDocumentsQuery) query: ReceiptDocumentsQuery,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    return this.documentsService.list(workspaceId, query, selfMemberId);
  }

  @Get(':id')
  @WorkspaceAuth(Permission.STATEMENT_VIEW)
  @SchemaResponse(ReceiptRecord)
  async findOne(
    @SchemaParams(ReceiptParams) { id }: ReceiptParams,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() viewerMemberId: string | null,
  ) {
    const receipt = await this.receiptsService.findOne(id, workspaceId, viewerMemberId);
    if (!receipt) {
      throw new BadRequestException(appError('RECEIPT_NOT_FOUND'));
    }
    return receipt;
  }

  @Patch(':id')
  @WorkspaceAuth(Permission.STATEMENT_EDIT)
  @SchemaResponse(ReceiptRecordUpdate)
  async update(
    @SchemaParams(ReceiptParams) { id }: ReceiptParams,
    @WorkspaceId() workspaceId: string,
    @SchemaBody(UpdateReceiptBody) dto: UpdateReceiptBody,
    @CurrentUser() user: User,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    const receipt = await this.receiptsService.update(
      id,
      workspaceId,
      { ...withoutNulls(dto), status: toEnum(ReceiptStatus, dto.status) ?? undefined },
      user.id,
    );
    if (!receipt) {
      throw new BadRequestException(appError('RECEIPT_NOT_FOUND'));
    }
    return this.receiptMatchService.seenBy(receipt, selfMemberId);
  }

  @Get(':id/tax')
  @WorkspaceAuth(Permission.STATEMENT_VIEW)
  @ApiOperation({ summary: "The tax rate and amount on the receipt's transaction" })
  @SchemaResponse(ReceiptTax)
  async getTax(
    @SchemaParams(ReceiptParams) { id }: ReceiptParams,
    @WorkspaceId() workspaceId: string,
  ) {
    const tax = await this.receiptsService.getTax(id, workspaceId);
    if (!tax) {
      throw new BadRequestException(appError('RECEIPT_NOT_FOUND'));
    }
    return tax;
  }

  @Put(':id/tax')
  @WorkspaceAuth(Permission.STATEMENT_EDIT)
  @ApiOperation({
    summary: "Pick the tax rate of the receipt's transaction, or null to follow the rules",
  })
  @ApiResponse({ status: 404, description: 'Tax rate not found in this workspace' })
  @ApiResponse({ status: 409, description: 'No transaction yet, or it is on a filed return' })
  @SchemaResponse(ReceiptTax)
  async setTax(
    @SchemaParams(ReceiptParams) { id }: ReceiptParams,
    @WorkspaceId() workspaceId: string,
    @SchemaBody(SetReceiptTaxBody) dto: SetReceiptTaxBody,
    @CurrentUser() user: User,
  ) {
    const tax = await this.receiptsService.setTax(id, workspaceId, dto.taxRateId, user.id);
    if (!tax) {
      throw new BadRequestException(appError('RECEIPT_NOT_FOUND'));
    }
    return tax;
  }

  /** Bank rows this receipt may document, best first; recomputes the stored suggestion too. */
  @Get(':id/transaction-matches')
  @WorkspaceAuth(Permission.STATEMENT_VIEW)
  @SchemaResponse(ReceiptTransactionMatches)
  async transactionMatches(
    @SchemaParams(ReceiptParams) { id }: ReceiptParams,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    const receipt = await this.receiptMatchService.refresh(id, workspaceId);
    if (!receipt) {
      throw new BadRequestException(appError('RECEIPT_NOT_FOUND'));
    }
    const candidates = await this.receiptMatchService.candidates(receipt, selfMemberId);
    return {
      ...(await this.receiptMatchService.suggestionFor(receipt, selfMemberId)),
      data: candidates.map(entry => ({
        id: entry.candidate.id,
        transactionDate: entry.candidate.transactionDate,
        counterpartyName: entry.candidate.counterpartyName,
        amount: entry.candidate.amount,
        currency: entry.candidate.currency,
        score: Number(entry.score.toFixed(2)),
        daysApart: Number(entry.daysApart.toFixed(1)),
      })),
    };
  }

  @Get(':id/split-suggestion')
  @WorkspaceAuth(Permission.STATEMENT_VIEW)
  @SchemaResponse(ReceiptSplitSuggestion)
  async splitSuggestion(
    @SchemaParams(ReceiptParams) { id }: ReceiptParams,
    @WorkspaceId() workspaceId: string,
  ) {
    return this.receiptSplitService.suggest(id, workspaceId);
  }

  @Post(':id/split')
  @WorkspaceAuth(Permission.STATEMENT_EDIT)
  @SchemaResponse(ReceiptSplitResult)
  async split(
    @SchemaParams(ReceiptParams) { id }: ReceiptParams,
    @SchemaBody(ApplyReceiptSplitBody) dto: ApplyReceiptSplitBody,
    @WorkspaceId() workspaceId: string,
    @CurrentUser() user: User,
  ) {
    return this.receiptSplitService.apply(id, workspaceId, user.id, dto.items ?? undefined);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @WorkspaceAuth(Permission.STATEMENT_EDIT)
  async delete(
    @SchemaParams(ReceiptParams) { id }: ReceiptParams,
    @SchemaQuery(ReceiptDeleteQuery) { withExpense }: ReceiptDeleteQuery,
    @WorkspaceId() workspaceId: string,
    @CurrentUser() user: User,
    @Req() { apiKey }: AuthenticatedRequest,
  ) {
    await this.receiptsService.delete(id, workspaceId, user.id, { withExpense, apiKey });
  }
}
