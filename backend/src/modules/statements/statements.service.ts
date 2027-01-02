import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { appDefaultCurrency, fillOwnCurrency } from '../../common/utils/currency.util';
import { validateFile } from '../../common/utils/file-validator.util';
import { loadCurrency } from '../../common/utils/workspace-time-zone.util';
import type {
  ConvertDroppedSampleBody,
  CreateManualExpenseBody,
  StatementsQuery,
  UpdateStatementBody,
} from '../../contracts';
import { Workspace, WorkspaceMember } from '../../entities';
import { ActorType, AuditAction, EntityType, Severity } from '../../entities/audit-event.entity';
import { Statement, StatementStatus } from '../../entities/statement.entity';
import { Transaction } from '../../entities/transaction.entity';
import { User } from '../../entities/user.entity';
import { AuditService } from '../audit/audit.service';
import { StatementParsingQueue } from '../parsing/queue/statement-parsing.queue';
import { StatementProcessingService } from '../parsing/services/statement-processing.service';
import { type DecimalMark, unreadFields } from './decimal-mark-answer';
import { DroppedSampleService } from './dropped-sample.service';
import { ManualExpenseService } from './manual-expense.service';
import { clearRowsForReread, REREAD_NOT_QUEUED } from './reread-rows';
import { ReceiptStatementService } from './services/receipt-statement.service';
import { rereadable } from './sms-booking';
import { ensureCanModifyStatement } from './statement-access';
import { dateOnly } from './statement-date-only.util';
import { StatementFilesService } from './statement-files.service';
import { StatementListService } from './statement-list.service';
import { StatementTrashService } from './statement-trash.service';
import { StatementUploadService } from './statement-upload.service';

@Injectable()
export class StatementsService {
  constructor(
    @InjectRepository(Statement)
    private statementRepository: Repository<Statement>,
    @InjectRepository(Transaction)
    _transactionRepository: Repository<Transaction>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(WorkspaceMember)
    private readonly workspaceMemberRepository: Repository<WorkspaceMember>,
    private statementProcessingService: StatementProcessingService,
    private readonly statementParsingQueue: StatementParsingQueue,
    private readonly receiptStatementService: ReceiptStatementService,
    private readonly auditService: AuditService,
    private readonly statementFiles: StatementFilesService,
    private readonly statementTrash: StatementTrashService,
    private readonly manualExpenses: ManualExpenseService,
    private readonly uploads: StatementUploadService,
    private readonly droppedSamples: DroppedSampleService,
    private readonly list: StatementListService,
  ) {}

  private async ensureCanModify(
    statement: Statement,
    userId: string,
    workspaceId: string,
  ): Promise<void> {
    await ensureCanModifyStatement(this.workspaceMemberRepository, statement, userId, workspaceId);
  }

  async createManualExpense(params: {
    user: User;
    workspaceId: string;
    payload: CreateManualExpenseBody;
    files: Express.Multer.File[];
  }): Promise<Statement> {
    return this.manualExpenses.create(params);
  }

  async createFromReceiptScan(params: {
    user: User;
    workspaceId: string;
    files: Express.Multer.File[];
    language?: string;
  }): Promise<Statement[]> {
    return this.receiptStatementService.createFromReceiptScan(params);
  }

  async convertDroppedSampleToTransaction(
    id: string,
    userId: string,
    workspaceId: string,
    payload: ConvertDroppedSampleBody,
  ): Promise<{ statement: Statement; transaction: Transaction }> {
    const statement = await this.findOne(id, workspaceId);
    return this.droppedSamples.convert(statement, userId, workspaceId, payload);
  }

  async create(
    user: User,
    workspaceId: string,
    file: Express.Multer.File,
    walletId?: string,
    branchId?: string,
    allowDuplicates = false,
    requireManualCategorySelection = false,
    bankSync = false,
  ): Promise<Statement> {
    return this.uploads.create(
      user,
      workspaceId,
      file,
      walletId,
      branchId,
      allowDuplicates,
      requireManualCategorySelection,
      bankSync,
    );
  }

  async findAll(
    workspaceId: string,
    filters: StatementsQuery = {},
    viewerMemberId: string | null = null,
  ): Promise<{
    data: Statement[];
    total: number;
    page: number;
    limit: number;
  }> {
    return this.list.list(workspaceId, filters, viewerMemberId);
  }

  async findOne(id: string, workspaceId: string): Promise<Statement> {
    return this.list.findOne(id, workspaceId);
  }

  /** `findOne` for an answer: a row with no currency is in the workspace's, not the installation's. */
  async findOneForAnswer(id: string, workspaceId: string, viewer: string | null) {
    const statement = await this.findOne(id, workspaceId);
    await this.list.withhold([statement], workspaceId, viewer);
    const own =
      (await loadCurrency(
        this.statementRepository.manager.getRepository(Workspace),
        workspaceId,
      )) ?? appDefaultCurrency();
    fillOwnCurrency(statement.transactions ?? [], own);
    return statement;
  }

  async updateMetadata(
    id: string,
    userId: string,
    workspaceId: string,
    updateDto: UpdateStatementBody,
  ): Promise<Statement> {
    const statement = await this.findOne(id, workspaceId);
    await this.ensureCanModify(statement, userId, workspaceId);

    if (updateDto.balanceStart !== undefined) {
      statement.balanceStart =
        updateDto.balanceStart === null ? null : Number(updateDto.balanceStart);
    }

    if (updateDto.balanceEnd !== undefined) {
      statement.balanceEnd = updateDto.balanceEnd === null ? null : Number(updateDto.balanceEnd);
    }

    if (updateDto.statementDateFrom !== undefined) {
      statement.statementDateFrom = updateDto.statementDateFrom
        ? new Date(updateDto.statementDateFrom)
        : null;
    }

    if (updateDto.statementDateTo !== undefined) {
      statement.statementDateTo = updateDto.statementDateTo
        ? new Date(updateDto.statementDateTo)
        : null;
    }

    if (statement.parsingDetails) {
      statement.parsingDetails = {
        ...statement.parsingDetails,
        metadataExtracted: {
          ...(statement.parsingDetails.metadataExtracted || {}),
          balanceStart: statement.balanceStart ?? undefined,
          balanceEnd: statement.balanceEnd ?? undefined,
          dateFrom: dateOnly(statement.statementDateFrom),
          dateTo: dateOnly(statement.statementDateTo),
        },
      };
    }

    return this.statementRepository.save(statement);
  }

  async attachFile(
    id: string,
    userId: string,
    workspaceId: string,
    file: Express.Multer.File,
  ): Promise<Statement> {
    validateFile(file);
    return this.uploads.attachFile(await this.findOne(id, workspaceId), userId, workspaceId, file);
  }

  async moveToTrash(id: string, userId: string, workspaceId: string): Promise<Statement> {
    return this.statementTrash.trash(await this.findOne(id, workspaceId), userId, workspaceId);
  }

  async permanentDelete(...args: Parameters<StatementTrashService['permanentDelete']>) {
    await this.statementTrash.permanentDelete(...args);
  }

  async remove(id: string, userId: string, workspaceId: string): Promise<void> {
    // For backward compatibility, remove now does soft delete
    await this.moveToTrash(id, userId, workspaceId);
  }

  async reprocess(
    id: string,
    userId: string,
    workspaceId: string,
    mode: 'merge' | 'replace' = 'merge',
    decimalMark?: DecimalMark,
  ): Promise<Statement> {
    const statement = await this.findOne(id, workspaceId);
    await this.ensureCanModify(rereadable(statement), userId, workspaceId);

    if (statement.status === StatementStatus.PROCESSING) {
      return statement;
    }

    statement.status = StatementStatus.UPLOADED;
    statement.errorMessage = null;
    // A new reading starts with a full set of tries, not what the failed ones left.
    statement.parsingAttempts = 0;
    statement.processedAt = null;
    Object.assign(statement, unreadFields(statement, decimalMark));
    // Whatever can fail comes before the rows go, and the rows go with the save, or not at all.
    statement.currency = await this.uploads.currencyFor(statement.walletId, statement.workspaceId);
    await this.statementRepository.manager.transaction(async manager => {
      await clearRowsForReread(manager.getRepository(Transaction), id, workspaceId, mode);
      await manager.getRepository(Statement).save(statement);
    });

    // Rows are gone and the statement is saved: a lost job must not leave it silent.
    await this.statementParsingQueue.enqueue(statement.id).catch(async error => {
      await this.statementRepository.update(
        { id: statement.id, workspaceId },
        { status: StatementStatus.ERROR, errorMessage: REREAD_NOT_QUEUED },
      );
      throw error;
    });

    return statement;
  }

  async commitImport(id: string, userId: string, workspaceId: string): Promise<Statement> {
    const statement = await this.findOne(id, workspaceId);
    await this.ensureCanModify(statement, userId, workspaceId);
    return this.statementProcessingService.commitImport(statement.id, workspaceId);
  }

  /**
   * Accepts a statement whose balance did not reconcile, releasing it into
   * analytics. The unreconciled figures are kept in `parsingDetails.validation`
   * and the acknowledgement is audited, so the discrepancy stays traceable.
   */
  async confirmBalance(id: string, userId: string, workspaceId: string): Promise<Statement> {
    const statement = await this.findOne(id, workspaceId);
    await this.ensureCanModify(statement, userId, workspaceId);

    if (statement.status !== StatementStatus.NEEDS_REVIEW) {
      throw new BadRequestException(appError('STATEMENT_NOT_AWAITING_BALANCE'));
    }

    const user = await this.userRepository.findOne({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
      },
    });
    const actorLabel = user?.email || user?.name || 'User';

    const before = { status: statement.status };
    statement.status = StatementStatus.COMPLETED;
    statement.parsingDetails = {
      ...(statement.parsingDetails || {}),
      balanceConfirmation: {
        confirmedBy: userId,
        confirmedAt: new Date().toISOString(),
      },
    };

    const saved = await this.statementRepository.save(statement);

    await this.auditService.createEvent({
      workspaceId,
      actorType: ActorType.USER,
      actorId: userId,
      actorLabel,
      entityType: EntityType.STATEMENT,
      entityId: statement.id,
      action: AuditAction.UPDATE,
      diff: { before, after: { status: saved.status } },
      meta: {
        reason: 'balance-mismatch-confirmed',
        balanceCheck: statement.parsingDetails?.validation?.balanceCheck ?? null,
      },
      severity: Severity.WARN,
      isUndoable: false,
    });

    return saved;
  }

  async getFileStream(id: string, workspaceId: string, viewer: string | null) {
    return this.statementFiles.fileStream(await this.list.findReadable(id, workspaceId, viewer));
  }

  async restoreFile(id: string, userId: string, workspaceId: string) {
    return this.statementTrash.restore(id, userId, workspaceId);
  }

  async getThumbnail(
    id: string,
    workspaceId: string,
    viewer: string | null,
    requestedWidth?: number,
  ): Promise<Buffer> {
    const statement = await this.list.findReadable(id, workspaceId, viewer);
    return this.statementFiles.thumbnail(statement, requestedWidth);
  }

  async exportZip(
    workspaceId: string,
    viewer: string | null,
    outputStream: NodeJS.WritableStream,
  ): Promise<void> {
    const { data } = await this.findAll(workspaceId, {}, viewer);
    const statements = await this.list.readable(data, workspaceId, viewer);
    await this.statementFiles.exportZip(statements, outputStream);
  }
}
