import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import type { CaptureLocation } from '../../common/utils/capture-location.util';
import { normalizePagination } from '../../common/utils/pagination.util';
import { taxLockedConflict } from '../../common/utils/tax-lock.util';
import { assertWorkspaceOwned } from '../../common/utils/workspace-refs.util';
import type { ReceiptsQuery } from '../../contracts';
import {
  Category,
  Receipt,
  ReceiptJobStatus,
  ReceiptProcessingJob,
  ReceiptSource,
  ReceiptStatus,
  Statement,
  TaxRate,
  Transaction,
  VatStatus,
  Workspace,
} from '../../entities';
import { ActorType, AuditAction, EntityType } from '../../entities/audit-event.entity';
import { TaxSource, TransactionCategorySource } from '../../entities/transaction.entity';
import { AuditService } from '../audit/audit.service';
import type { CreateAuditEventDto } from '../audit/interfaces/audit-event.interface';
import { hasDecidedCategory } from '../classification/engine/category-decision';
import type { ReceiptApprovedEvent } from '../notifications/events/notification-events';
import { resolvePayeeId } from '../payees/payee-resolution';
import { readableReceiptFind, readableReceiptWhere } from '../statements/document-visibility';
import { TaxAssignmentService } from '../tax/tax-assignment.service';
import { TransactionAttachmentsService } from '../transactions/services/transaction-attachments.service';
import { TransactionDeleteService } from '../transactions/services/transaction-delete.service';
import { WorkspaceCurrencyService } from '../workspaces/workspace-currency.service';
import { bookedRowUpdate } from './booked-row-update';
import type { ReceiptWithCategory } from './helpers/attach-receipt-categories';
import { attachTarget } from './helpers/attach-target';
import { attachableRow } from './helpers/attachable-row';
import { scanTransactionUpdate, updateBookedRow, withLedgerSides } from './helpers/booked-row';
import { receiptsAsSeen } from './helpers/readable-match';
import { receiptTransactionFields, withReceiptEdits } from './helpers/receipt-transaction-fields';
import { findScanTransaction } from './helpers/scan-transaction';
import { announceReceiptApproval } from './receipt-approval-events';
import {
  categoryChangesOnly,
  categoryIfEdited,
  syncStatementCategory,
} from './receipt-category-sync';
import { deleteReceiptSteps } from './receipt-delete-steps';
import { type ExpenseDeleteOptions, expenseRowsOf } from './receipt-expense';
import { copyFileToTransaction } from './receipt-file-copy';
import { ReceiptProcessorService } from './services/receipt-processor.service';

export interface ApproveReceiptOptions {
  /** Bank row to attach to; `null` forces a new transaction; omitted uses the stored suggestion. */
  attachTo?: string | null;
  /** Who approved; needed to record the copied file attachment. */
  userId?: string;
  /** Who approves, as a member: another member's private row is no row to attach to. */
  viewerMemberId?: string | null;
}

type UploadParams = {
  userId: string;
  workspaceId: string;
  files: Express.Multer.File[];
  language?: string;
  captureLocation?: CaptureLocation;
};

type ScanParams = {
  userId: string;
  workspaceId: string;
  file: Express.Multer.File;
  language?: string;
  captureLocation?: CaptureLocation;
  /** Where the file came from; defaults to the in-app camera scan. */
  source?: ReceiptSource;
};

const MANUAL_RECEIPT_WORKER_ID = 'manual-receipt-sync';

/** How an approval settled a receipt. */
/** What `GET`/`PUT /receipts/:id/tax` answer (contract `ReceiptTax`). */
export interface ReceiptTaxView {
  transactionId: string | null;
  assessable: boolean;
  locked: boolean;
  taxRateId: string | null;
  taxSource: TaxSource | null;
  taxAmount: number | null;
}

type ApproveMode = NonNullable<ReceiptApprovedEvent['mode']>;

@Injectable()
export class ReceiptsService {
  private readonly logger = new Logger(ReceiptsService.name);

  constructor(
    @InjectRepository(Receipt)
    private readonly receiptRepository: Repository<Receipt>,
    @InjectRepository(ReceiptProcessingJob)
    private readonly jobRepository: Repository<ReceiptProcessingJob>,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    @InjectRepository(Statement)
    private readonly statementRepository: Repository<Statement>,
    @InjectRepository(Category)
    private readonly categoryRepository: Repository<Category>,
    private readonly receiptProcessor: ReceiptProcessorService,
    private readonly eventEmitter: EventEmitter2,
    private readonly auditService: AuditService,
    private readonly workspaceCurrency: WorkspaceCurrencyService,
    private readonly transactionDelete: TransactionDeleteService,
    @Optional()
    private readonly attachmentsService?: TransactionAttachmentsService,
    @Optional()
    private readonly taxAssignmentService?: TaxAssignmentService,
  ) {}

  async createFromUpload(params: UploadParams): Promise<Receipt> {
    const [file] = params.files;
    const receipt = this.buildReceipt({
      userId: params.userId,
      workspaceId: params.workspaceId,
      source: ReceiptSource.UPLOAD,
      file,
      language: params.language,
      captureLocation: params.captureLocation,
    });

    const savedReceipt = await this.receiptRepository.save(receipt);
    const job = await this.createManualJob(
      savedReceipt.id,
      params.userId,
      'manual-upload',
      params.language,
    );
    await this.receiptProcessor.processReceipt(job);

    const result =
      (await this.receiptRepository.findOne({
        where: { id: savedReceipt.id, workspaceId: params.workspaceId },
      })) ?? savedReceipt;
    await this.recordCreate(result, params.userId, params.workspaceId);
    return result;
  }

  async createFromScan(params: ScanParams): Promise<Receipt> {
    const receipt = this.buildReceipt({
      userId: params.userId,
      workspaceId: params.workspaceId,
      source: params.source ?? ReceiptSource.SCAN,
      file: params.file,
      language: params.language,
      captureLocation: params.captureLocation,
    });

    const savedReceipt = await this.receiptRepository.save(receipt);
    const job = await this.createManualJob(
      savedReceipt.id,
      params.userId,
      'manual-scan',
      params.language,
    );
    await this.receiptProcessor.processReceipt(job);

    const result =
      (await this.receiptRepository.findOne({
        where: { id: savedReceipt.id, workspaceId: params.workspaceId },
      })) ?? savedReceipt;
    await this.recordCreate(result, params.userId, params.workspaceId);
    return result;
  }

  async findAll(workspaceId: string, query: ReceiptsQuery, viewerMemberId: string | null) {
    const { page, limit, skip } = normalizePagination(query);
    const [data, total] = await this.receiptRepository.findAndCount({
      where: {
        workspaceId,
        id: await readableReceiptWhere(this.receiptRepository, workspaceId, viewerMemberId),
        ...(query.source && { source: query.source }),
        ...(query.status && { status: query.status }),
        ...(query.statementId && { statementId: query.statementId }),
      } as Record<string, unknown>,
      order: { receivedAt: 'DESC' },
      skip,
      take: limit,
    });

    return { data: await this.asSeen(data, workspaceId, viewerMemberId), total, page, limit };
  }

  async findOne(
    id: string,
    workspaceId: string,
    viewerMemberId: string | null,
  ): Promise<(ReceiptWithCategory & { transactionSplit: boolean }) | null> {
    const receipt = await this.receiptRepository.findOne({
      where: await readableReceiptFind(this.receiptRepository, workspaceId, viewerMemberId, id),
    });
    if (!receipt) {
      return null;
    }
    const [withCategory] = await this.asSeen([receipt], workspaceId, viewerMemberId);
    // Whether the row it documents is split by its items, so the page offers undo.
    const transaction = receipt.transactionId
      ? await this.transactionRepository.findOne({
          where: { id: receipt.transactionId, workspaceId },
          select: { id: true, splitGroupId: true },
        })
      : null;
    return Object.assign(withCategory, { transactionSplit: Boolean(transaction?.splitGroupId) });
  }

  /** With the category looked up, and no suggestion naming a row the viewer cannot read. */
  private asSeen(receipts: Receipt[], workspaceId: string, viewer: string | null) {
    const repos = { categories: this.categoryRepository, transactions: this.transactionRepository };
    return receiptsAsSeen(receipts, repos, workspaceId, viewer);
  }

  async update(
    id: string,
    workspaceId: string,
    dto: {
      status?: ReceiptStatus;
      parsedData?: Record<string, unknown>;
      statementId?: string | null;
    },
    // Only a user's edit is audited; the scan linking its own statement passes none.
    userId?: string,
  ) {
    const receipt = await this.receiptRepository.findOne({ where: { id, workspaceId } });
    if (!receipt) {
      return null;
    }
    // The category is copied onto the receipt's transaction: one of this workspace's only.
    await assertWorkspaceOwned(
      this.receiptRepository.manager,
      Category,
      [dto.parsedData?.categoryId as string | null | undefined],
      workspaceId,
    );
    const before = this.changedFields(receipt, dto);

    if (dto.status) {
      receipt.status = dto.status;
    }

    // The form sends every field: a category equal to the stored one is no choice (#688).
    const parsedEdits = dto.parsedData && categoryChangesOnly(dto.parsedData, receipt.parsedData);
    if (parsedEdits) {
      // Where a category came from is the server's to say, never the client's.
      const { categorySource: _source, categoryReason: _reason, ...edits } = parsedEdits;
      receipt.parsedData = withReceiptEdits(receipt.parsedData, edits);
      // A category a person picked on the receipt is theirs, and teaches the payee.
      if (userId && parsedEdits.categoryId !== undefined) {
        receipt.parsedData.categorySource = parsedEdits.categoryId
          ? TransactionCategorySource.MANUAL
          : null;
        receipt.parsedData.categoryReason = null;
      }
    }

    if (dto.statementId !== undefined) {
      receipt.statementId = dto.statementId;
    }

    // The row first: one it refuses (money paid back for it) leaves the receipt as it was.
    if (parsedEdits) {
      await this.syncBookedTransaction(receipt, workspaceId, parsedEdits);
    }
    const saved = await this.receiptRepository.save(receipt);
    if (parsedEdits?.categoryId !== undefined || dto.statementId !== undefined) {
      await syncStatementCategory(
        this.transactionRepository.manager,
        saved,
        workspaceId,
        this.taxAssignmentService,
      );
    }

    if (userId) {
      await this.recordAudit({
        workspaceId,
        actorType: ActorType.USER,
        actorId: userId,
        entityType: EntityType.RECEIPT,
        entityId: saved.id,
        action: AuditAction.UPDATE,
        diff: { before, after: this.changedFields(saved, dto) },
      });
    }

    return saved;
  }

  /**
   * The tax on the transaction the receipt stands for: the row it was approved
   * into or attached to, else its scan's row. Null when the receipt is unknown.
   */
  async getTax(id: string, workspaceId: string): Promise<ReceiptTaxView | null> {
    const receipt = await this.receiptRepository.findOne({ where: { id, workspaceId } });
    if (!receipt) {
      return null;
    }
    return this.taxView(await this.findReceiptTransaction(receipt, workspaceId), workspaceId);
  }

  /**
   * Pins the rate a person picked on the receipt to its transaction, or with
   * null hands the row back to the rules and the workspace default. The figures
   * are worked out by the tax engine, as for any other row.
   */
  async setTax(
    id: string,
    workspaceId: string,
    taxRateId: string | null,
    userId: string,
  ): Promise<ReceiptTaxView | null> {
    const receipt = await this.receiptRepository.findOne({ where: { id, workspaceId } });
    if (!receipt) {
      return null;
    }
    const target = await this.findReceiptTransaction(receipt, workspaceId);
    if (!target) {
      throw new ConflictException(appError('RECEIPT_NO_TRANSACTION_TO_TAX'));
    }
    if (target.taxLocked) {
      throw taxLockedConflict(1);
    }
    if (taxRateId) {
      const owned = await this.transactionRepository.manager
        .getRepository(TaxRate)
        .exists({ where: { id: taxRateId, workspaceId } });
      if (!owned) {
        throw new NotFoundException(appError('RECEIPT_TAX_RATE_NOT_FOUND'));
      }
    }

    const before = { taxRateId: target.taxRateId, taxSource: target.taxSource };
    await this.transactionRepository.update(
      { id: target.id, workspaceId, taxLocked: false },
      taxRateId
        ? { taxRateId, taxSource: TaxSource.MANUAL }
        : // Not manual any more, so reassess derives the rate again.
          { taxRateId: null, taxSource: null },
    );
    await this.taxAssignmentService?.reassess(workspaceId, { ids: [target.id] });

    const updated = await this.transactionRepository.findOneOrFail({
      where: { id: target.id, workspaceId },
    });
    await this.recordAudit({
      workspaceId,
      actorType: ActorType.USER,
      actorId: userId,
      entityType: EntityType.TRANSACTION,
      entityId: target.id,
      action: AuditAction.UPDATE,
      diff: { before, after: { taxRateId: updated.taxRateId, taxSource: updated.taxSource } },
    });
    return this.taxView(updated, workspaceId);
  }

  private async findReceiptTransaction(
    receipt: Receipt,
    workspaceId: string,
  ): Promise<Transaction | null> {
    return receipt.transactionId
      ? this.transactionRepository.findOne({ where: { id: receipt.transactionId, workspaceId } })
      : findScanTransaction(this.transactionRepository.manager, receipt, workspaceId);
  }

  private async taxView(
    transaction: Transaction | null,
    workspaceId: string,
  ): Promise<ReceiptTaxView> {
    const workspace = await this.transactionRepository.manager.getRepository(Workspace).findOne({
      where: { id: workspaceId },
      select: { id: true, vatStatus: true },
    });
    return {
      transactionId: transaction?.id ?? null,
      assessable: workspace?.vatStatus === VatStatus.REGISTERED,
      locked: transaction?.taxLocked ?? false,
      taxRateId: transaction?.taxRateId ?? null,
      taxSource: transaction?.taxSource ?? null,
      taxAmount: transaction?.taxAmount ?? null,
    };
  }

  /**
   * Every figure sums transactions, not receipts, so an edit to a receipt has
   * to reach the row it stands for, or the documents list shows one date and
   * every number another. The row the receipt booked itself (its scan's row, or
   * the one approval created) takes every field the edit touched. A scan's row
   * exists before approval, while the receipt has no transactionId yet: Review
   * lists it. A row it was attached to (a bank row) keeps the bank's date and
   * amount and takes only a category picked here. A row filed on a tax return
   * does not change.
   */
  private async syncBookedTransaction(
    receipt: Receipt,
    workspaceId: string,
    edits: Record<string, unknown>,
  ): Promise<void> {
    const target = receipt.transactionId
      ? await this.transactionRepository.findOne({
          where: { id: receipt.transactionId, workspaceId },
        })
      : await findScanTransaction(this.transactionRepository.manager, receipt, workspaceId);
    if (!target || target.taxLocked) {
      return;
    }

    if (await this.isBookedByReceipt(receipt, target, workspaceId)) {
      const touched = Object.keys(edits).some(key => SYNCED_RECEIPT_FIELDS.has(key));
      if (!touched) {
        return;
      }
      const currency = await this.workspaceCurrency.resolve(workspaceId);
      const fields = categoryIfEdited(
        edits,
        receiptTransactionFields(receipt, workspaceId, currency),
      );
      await assertWorkspaceOwned(
        this.transactionRepository.manager,
        Category,
        [fields.categoryId],
        workspaceId,
      );
      // update() skips the subscriber: the vendor may have changed. A split row
      // takes only what its parts share (#686).
      await updateBookedRow(this.transactionRepository, this.eventEmitter, target, workspaceId, {
        ...scanTransactionUpdate(fields, Boolean(receipt.parsedData?.date)),
        payeeId: await resolvePayeeId(this.transactionRepository.manager, workspaceId, fields),
      });
    } else if (receipt.parsedData?.categoryId && edits.categoryId !== undefined) {
      await this.transactionRepository.update(
        { id: target.id, workspaceId },
        {
          categoryId: receipt.parsedData.categoryId,
          categorySource: receipt.parsedData.categorySource ?? null,
          categoryReason: receipt.parsedData.categoryReason ?? null,
        },
      );
    } else {
      return;
    }
    // update() skips the tax subscriber; the new amount or category may carry another rate.
    await this.taxAssignmentService?.reassess(workspaceId, { ids: [target.id] });
  }

  /**
   * Whether the receipt booked this row itself rather than being attached to an
   * existing one: the row on its own scan's statement, or a row approval created
   * (no statement, wallet or crypto wallet; a bank row always has a statement).
   */
  private async isBookedByReceipt(
    receipt: Receipt,
    target: Transaction,
    workspaceId: string,
  ): Promise<boolean> {
    if (target.statementId) {
      if (target.statementId !== receipt.statementId) {
        return false;
      }
      const statement = await this.statementRepository.findOne({
        where: { id: target.statementId, workspaceId },
        select: {
          id: true,
          parsingDetails: true,
        },
      });
      return statement?.parsingDetails?.detectedBy === 'receipt-scan';
    }
    return !(target.walletId || target.cryptoWalletId);
  }

  async approve(
    id: string,
    workspaceId: string,
    userId: string,
    options: Omit<ApproveReceiptOptions, 'userId'> = {},
  ) {
    const workspaceCurrency = await this.workspaceCurrency.resolve(workspaceId);
    const result = await this.approveOnce(
      id,
      workspaceId,
      receipt => this.buildTransactionFromReceipt(receipt, workspaceId, workspaceCurrency),
      { ...options, userId },
    );
    if (!result) return null;
    if (result.created || result.attached) {
      await this.recordAudit(this.approveEvent(result, userId, workspaceId));
    }
    const { receipt, transaction, attached, created } = result;
    return { receipt, transaction, attached, created };
  }

  /**
   * Turns a receipt into its transaction at most once. The receipt row is locked
   * for the duration, so a repeated or concurrent approve finds the transaction
   * the first one made and returns it instead of booking the expense twice.
   * Every approve path goes through it;
   * `buildTransaction` only decides the new transaction's fields.
   */
  async approveOnce(
    receiptId: string,
    workspaceId: string,
    buildTransaction: (receipt: Receipt) => Partial<Transaction>,
    options: ApproveReceiptOptions = {},
  ): Promise<{
    receipt: Receipt;
    transaction: Transaction;
    created: boolean;
    /** The receipt was attached to a transaction that already existed: a bank row, or its scan's own. */
    attached: boolean;
    /** How this call approved it; null when it had been approved before. */
    mode: ApproveMode | null;
    /** An existing row it attached to was waiting, and counts from now on. */
    confirmed?: boolean;
    previousStatus: ReceiptStatus;
  } | null> {
    const result = await this.receiptRepository.manager.transaction(async manager => {
      const receipts = manager.getRepository(Receipt);
      const transactions = manager.getRepository(Transaction);
      const receipt = await receipts.findOne({
        where: { id: receiptId, workspaceId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!receipt) {
        return null;
      }
      if (receipt.transactionId) {
        const existing = await transactions.findOne({
          where: { id: receipt.transactionId, workspaceId },
        });
        if (existing) {
          return {
            receipt,
            transaction: existing,
            created: false,
            attached: false,
            mode: null as ApproveMode | null,
            previousStatus: receipt.status,
          };
        }
      }

      const scanTransaction = await findScanTransaction(manager, receipt, workspaceId);

      // Attach to the bank row the receipt documents (the suggestion, or the
      // one the user picked) instead of booking the expense a second time.
      // `attachTo: null` is the explicit "no, this is a new expense".
      const attachTo = attachTarget(options.attachTo, receipt, scanTransaction);
      if (attachTo) {
        const found = await transactions.findOne({ where: { id: attachTo, workspaceId } });
        // Another member's private row is not found; a row picked by hand the picker never offers is refused.
        const target = await attachableRow(manager, found, receipt, options);
        const taken = await receipts.findOne({
          where: { transactionId: attachTo, workspaceId },
          select: { id: true },
        });
        if (taken && taken.id !== receipt.id) {
          throw new ConflictException(appError('RECEIPT_TRANSACTION_TAKEN'));
        }
        // The bank row is the real payment; the transaction the scan booked
        // would count it twice. Flagged, not deleted, like any duplicate.
        // Flagging the scan row as a duplicate would take it out of a return it
        // was filed on, and a filed row's category is fixed.
        if (scanTransaction?.taxLocked && scanTransaction.id !== target.id) {
          throw taxLockedConflict(1);
        }
        if (scanTransaction && scanTransaction.id !== target.id) {
          await transactions.update(
            { id: scanTransaction.id, workspaceId },
            { isDuplicate: true, duplicateOfId: target.id },
          );
        }
        // Approving the receipt confirms the bank row it documents. As with a
        // matched entry in YNAB, the receipt's category wins over whatever the
        // import filled in, but never over one a person or their rule chose.
        const takesCategory =
          receipt.parsedData?.categoryId && !hasDecidedCategory(target) && !target.taxLocked;
        if (takesCategory) {
          await assertWorkspaceOwned(
            manager,
            Category,
            [receipt.parsedData.categoryId],
            workspaceId,
          );
        }
        await transactions.update(
          { id: target.id, workspaceId },
          takesCategory
            ? {
                isVerified: true,
                categoryId: receipt.parsedData.categoryId,
                categorySource: receipt.parsedData.categorySource ?? null,
                categoryReason: receipt.parsedData.categoryReason ?? null,
              }
            : { isVerified: true },
        );
        const previousStatus = receipt.status;
        receipt.status = ReceiptStatus.APPROVED;
        receipt.transactionId = target.id;
        receipt.createdTransaction = false;
        const saved = await receipts.save(receipt);
        return {
          receipt: saved,
          transaction: target,
          created: false,
          attached: true,
          mode: (scanTransaction?.id === target.id
            ? 'confirmed_scan'
            : 'attached_to_bank_row') as ApproveMode,
          previousStatus,
          confirmed: !target.isVerified,
        };
      }

      // A scan booked its transaction at upload; approving confirms it with the
      // receipt as it stands now instead of booking the expense again.
      if (scanTransaction?.taxLocked) {
        throw taxLockedConflict(1);
      }
      // Whatever the stored or the requested category, it must be one of this workspace's.
      const fields = buildTransaction(receipt);
      await assertWorkspaceOwned(manager, Category, [fields.categoryId], workspaceId);
      if (scanTransaction) {
        // update() skips the subscriber: the vendor may have been corrected since
        // the upload. A scan row split in Review keeps its parts' money (#686).
        const { where, set } = bookedRowUpdate(scanTransaction, workspaceId, {
          // A category the row was given since (Review, the card) is kept (#688).
          ...scanTransactionUpdate(
            hasDecidedCategory(scanTransaction) ? categoryIfEdited({}, fields) : fields,
            Boolean(receipt.parsedData?.date),
          ),
          payeeId: await resolvePayeeId(manager, workspaceId, fields),
          isVerified: true,
        });
        await transactions.update(where, set);
        const previousStatus = receipt.status;
        receipt.status = ReceiptStatus.APPROVED;
        receipt.transactionId = scanTransaction.id;
        receipt.createdTransaction = false;
        const saved = await receipts.save(receipt);
        const confirmed = await transactions.findOneOrFail({
          where: { id: scanTransaction.id, workspaceId },
        });
        return {
          receipt: saved,
          transaction: confirmed,
          created: false,
          attached: true,
          mode: 'confirmed_scan' as ApproveMode,
          previousStatus,
          confirmed: !scanTransaction.isVerified,
        };
      }

      const transaction = await transactions.save(
        transactions.create(withLedgerSides({ ...fields, isVerified: true })),
      );
      const previousStatus = receipt.status;
      receipt.status = ReceiptStatus.APPROVED;
      receipt.transactionId = transaction.id;
      receipt.createdTransaction = true;
      const saved = await receipts.save(receipt);
      return {
        receipt: saved,
        transaction,
        created: true,
        attached: false,
        mode: 'created' as ApproveMode,
        previousStatus,
      };
    });

    if (result?.attached) {
      await copyFileToTransaction(
        this.attachmentsService,
        this.logger,
        result.receipt,
        result.transaction.id,
        options.userId,
      );
      // Attaching wrote the row with update(): the tax subscriber did not see its new category.
      await this.taxAssignmentService?.reassess(workspaceId, { ids: [result.transaction.id] });
    }

    announceReceiptApproval(this.eventEmitter, this.logger, result);
    return result;
  }

  async bulkApprove(
    receiptIds: string[],
    workspaceId: string,
    userId: string,
    categoryId?: string,
    viewerMemberId: string | null = null,
  ) {
    await assertWorkspaceOwned(this.receiptRepository.manager, Category, [categoryId], workspaceId);
    // Resolved once for the batch: a receipt whose parse found no currency is
    // booked in the workspace's own.
    const workspaceCurrency = await this.workspaceCurrency.resolve(workspaceId);
    const results = {
      approved: 0,
      failed: 0,
      errors: [] as Array<{ receiptId: string; error: string }>,
    };
    const auditEvents: CreateAuditEventDto[] = [];

    for (const receiptId of receiptIds) {
      try {
        const receipt = await this.receiptRepository.findOne({
          where: { id: receiptId, workspaceId },
        });

        if (!receipt) {
          results.failed += 1;
          results.errors.push({ receiptId, error: 'Receipt not found' });
          continue;
        }

        if (!(receipt.parsedData?.amount && receipt.parsedData?.date)) {
          results.failed += 1;
          results.errors.push({ receiptId, error: 'Missing required data' });
          continue;
        }

        const approved = await this.approveOnce(
          receiptId,
          workspaceId,
          locked =>
            this.buildTransactionFromReceipt(locked, workspaceId, workspaceCurrency, categoryId),
          { userId, viewerMemberId },
        );
        if (!approved) {
          results.failed += 1;
          results.errors.push({ receiptId, error: 'Receipt not found' });
          continue;
        }
        results.approved += 1;
        if (approved.created || approved.attached) {
          auditEvents.push(this.approveEvent(approved, userId, workspaceId));
        }
      } catch (error) {
        results.failed += 1;
        results.errors.push({
          receiptId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    await this.recordBatchAudit(auditEvents);

    return results;
  }

  /**
   * Deletes the receipt, and the expense its approval booked (see
   * `expenseRowsOf`) through the transactions' own delete, which an undo in
   * the activity log puts back. The receipt itself goes to the trash (its row
   * and files stay, every read skips it) unless `permanent`. `withExpense` answers for a receipt approved
   * before that was recorded; a scoped `apiKey` needs `transaction.delete` too.
   */
  async delete(id: string, workspaceId: string, userId: string, opts: ExpenseDeleteOptions = {}) {
    const receipt = await this.receiptRepository.findOne({ where: { id, workspaceId } });
    // Everything that can refuse is asked before the scan's statement is trashed.
    const scope = { workspaceId, userId, receipts: this.receiptRepository, ...opts };
    const expenseIds = receipt
      ? await expenseRowsOf(this.transactionRepository, this.transactionDelete, receipt, scope)
      : [];
    const statementDeleted = await deleteReceiptSteps(
      this.receiptRepository.manager,
      this.transactionDelete,
      { ...scope, id, receipt, expenseIds, permanent: opts.permanent },
    );

    if (receipt && statementDeleted !== null) {
      await this.recordAudit({
        workspaceId,
        actorType: ActorType.USER,
        actorId: userId,
        entityType: EntityType.RECEIPT,
        entityId: receipt.id,
        action: AuditAction.DELETE,
        diff: { before: receiptAuditSnapshot(receipt), after: null },
        meta: { statementId: receipt.statementId ?? null, statementDeleted, expenseIds },
      });
    }
    return { success: true, expenseDeleted: expenseIds.length > 0 };
  }

  private async recordCreate(receipt: Receipt, userId: string, workspaceId: string) {
    await this.recordAudit({
      workspaceId,
      actorType: ActorType.USER,
      actorId: userId,
      entityType: EntityType.RECEIPT,
      entityId: receipt.id,
      action: AuditAction.CREATE,
      diff: { before: null, after: receiptAuditSnapshot(receipt) },
      meta: { source: receipt.source, fileName: receipt.subject },
    });
  }

  private approveEvent(
    result: { receipt: Receipt; transaction: Transaction; previousStatus: ReceiptStatus },
    userId: string,
    workspaceId: string,
  ): CreateAuditEventDto {
    return {
      workspaceId,
      actorType: ActorType.USER,
      actorId: userId,
      entityType: EntityType.RECEIPT,
      entityId: result.receipt.id,
      action: AuditAction.UPDATE,
      diff: {
        before: { status: result.previousStatus, transactionId: null },
        after: { status: result.receipt.status, transactionId: result.transaction.id },
      },
      meta: { approved: true },
    };
  }

  /** The fields an update touches, so the diff shows only what the user changed. */
  private changedFields(
    receipt: Receipt,
    dto: {
      status?: ReceiptStatus;
      parsedData?: Record<string, unknown>;
      statementId?: string | null;
    },
  ): Record<string, unknown> {
    const fields: Record<string, unknown> = {};
    if (dto.status) {
      fields.status = receipt.status;
    }
    if (dto.statementId !== undefined) {
      fields.statementId = receipt.statementId ?? null;
    }
    if (dto.parsedData) {
      const parsed = (receipt.parsedData ?? {}) as Record<string, unknown>;
      fields.parsedData = Object.fromEntries(
        Object.keys(dto.parsedData).map(key => [key, parsed[key] ?? null]),
      );
    }
    return fields;
  }

  private async recordBatchAudit(events: CreateAuditEventDto[]): Promise<void> {
    if (events.length === 0) {
      return;
    }
    try {
      await this.auditService.createBatchEvents(events, randomUUID());
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Audit events failed for bulk receipt approval: ${message}`);
    }
  }

  // An audit failure must never fail the user's operation.
  private async recordAudit(event: CreateAuditEventDto): Promise<void> {
    try {
      await this.auditService.createEvent(event);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Audit event failed for receipt ${event.entityId}: ${message}`);
    }
  }

  async getFilePayload(id: string, workspaceId: string) {
    const receipt = await this.receiptRepository.findOne({ where: { id, workspaceId } });
    if (!receipt) {
      return null;
    }

    const attachment = receipt.metadata?.attachments?.[0];
    const filePath = receipt.attachmentPaths?.[0];

    if (!(attachment && filePath)) {
      return null;
    }

    const buffer = await fs.readFile(filePath);

    return {
      buffer,
      fileName: attachment.filename || receipt.subject,
      mimeType: attachment.mimeType || 'application/octet-stream',
    };
  }

  private async createManualJob(
    receiptId: string,
    userId: string,
    integrationId: 'manual-upload' | 'manual-scan',
    language?: string,
  ): Promise<ReceiptProcessingJob> {
    const job = this.jobRepository.create({
      userId,
      receiptId,
      status: ReceiptJobStatus.PROCESSING,
      progress: 0,
      lockedAt: new Date(),
      lockedBy: MANUAL_RECEIPT_WORKER_ID,
      payload: {
        integrationId,
        messageId: receiptId,
        historyId: language ?? 'auto',
      },
    });

    return this.jobRepository.save(job);
  }

  private buildReceipt(params: {
    userId: string;
    workspaceId: string;
    source: ReceiptSource;
    file: Express.Multer.File;
    language?: string;
    captureLocation?: CaptureLocation;
  }): Receipt {
    return this.receiptRepository.create({
      userId: params.userId,
      workspaceId: params.workspaceId,
      source: params.source,
      messageId: null,
      subject: params.file.originalname,
      sender:
        params.source === ReceiptSource.SCAN
          ? 'camera-scan'
          : params.source === ReceiptSource.TELEGRAM
            ? 'telegram'
            : 'manual-upload',
      receivedAt: new Date(),
      status: ReceiptStatus.NEW,
      attachmentPaths: [params.file.path],
      metadata: {
        attachments: [
          {
            id: params.file.filename,
            filename: params.file.originalname,
            mimeType: params.file.mimetype,
            size: params.file.size,
          },
        ],
        ...(params.captureLocation
          ? {
              captureLocation: {
                ...params.captureLocation,
                source: 'device' as const,
                capturedAt: new Date().toISOString(),
              },
            }
          : {}),
      },
      language: params.language && params.language !== 'auto' ? params.language : null,
      extractionMethod: null,
      confidence: null,
      isDuplicate: false,
    });
  }

  /**
   * The receipt image goes onto the bank row as an attachment, so it is found
   * where the expense is. Best effort: a missing file must not undo an approve.
   */
  private buildTransactionFromReceipt(
    receipt: Receipt,
    workspaceId: string,
    workspaceCurrency: string,
    categoryId?: string,
  ): Partial<Transaction> {
    // Without its own date the expense would be booked on the day it was
    // approved. Attaching to a bank row needs none: the bank's date stands.
    if (!receipt.parsedData?.date) {
      throw new BadRequestException(appError('RECEIPT_DATE_REQUIRED'));
    }
    return receiptTransactionFields(receipt, workspaceId, workspaceCurrency, categoryId);
  }
}

/** The receipt fields that live on the row it booked too, so an edit to one moves the row. */
const SYNCED_RECEIPT_FIELDS = new Set([
  'date',
  'amount',
  'currency',
  'vendor',
  'transactionType',
  'categoryId',
]);

/** Plain fields of a receipt for the audit diff: no file paths, metadata or relations. */
export function receiptAuditSnapshot(receipt: Receipt): Record<string, unknown> {
  return {
    source: receipt.source,
    status: receipt.status,
    subject: receipt.subject,
    vendor: receipt.parsedData?.vendor ?? null,
    amount: receipt.parsedData?.amount ?? null,
    currency: receipt.parsedData?.currency ?? null,
    date: receipt.parsedData?.date ?? null,
    categoryId: receipt.parsedData?.categoryId ?? null,
    statementId: receipt.statementId ?? null,
    transactionId: receipt.transactionId ?? null,
  };
}
