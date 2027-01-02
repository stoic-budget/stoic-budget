import { Injectable, Logger, Optional } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import * as fs from 'fs/promises';
import { Repository } from 'typeorm';
import { readExifGps } from '../../../common/utils/exif-gps.util';
import { roundToScale } from '../../../common/utils/money.util';
import { formatDay } from '../../../contracts/money/day';
import { Receipt, ReceiptJobStatus, ReceiptProcessingJob, ReceiptStatus } from '../../../entities';
import { readEInvoice } from '../../e-invoices/einvoice-reader';
import { parsedDocumentOf, summarizeEInvoice } from '../../e-invoices/einvoice-summary';
import type { ReceiptNeedsReviewEvent } from '../../notifications/events/notification-events';
import { NOT_READ_NOTE } from '../../parsing/helpers/scan-reading-notes.helper';
import { UniversalExtractorService } from '../../parsing/services/universal-extractor.service';
import { ReceiptCategoryService } from './receipt-category.service';
import { ReceiptDuplicateService } from './receipt-duplicate.service';
import { ReceiptLocationService } from './receipt-location.service';
import { ReceiptMatchService } from './receipt-match.service';

const MANUAL_RECEIPT_WORKER_ID = 'manual-receipt-sync';

@Injectable()
export class ReceiptProcessorService {
  private readonly logger = new Logger(ReceiptProcessorService.name);

  constructor(
    @InjectRepository(Receipt)
    private readonly receiptRepository: Repository<Receipt>,
    @InjectRepository(ReceiptProcessingJob)
    private readonly jobRepository: Repository<ReceiptProcessingJob>,
    private readonly extractor: UniversalExtractorService,
    private readonly duplicateService: ReceiptDuplicateService,
    private readonly categoryService: ReceiptCategoryService,
    private readonly locationService: ReceiptLocationService,
    @Optional()
    private readonly matchService?: ReceiptMatchService,
    @Optional()
    private readonly eventEmitter?: EventEmitter2,
  ) {}

  async processReceipt(job: ReceiptProcessingJob): Promise<Receipt | null> {
    let receipt: Receipt | null = null;

    try {
      if (!job.receiptId) {
        job.status = ReceiptJobStatus.FAILED;
        job.error = 'Receipt not found';
        await this.jobRepository.save(job);
        return null;
      }

      job.status = ReceiptJobStatus.PROCESSING;
      job.lockedAt = job.lockedAt ?? new Date();
      job.lockedBy = job.lockedBy ?? MANUAL_RECEIPT_WORKER_ID;
      job.progress = Math.max(job.progress ?? 0, 10);
      await this.jobRepository.save(job);

      receipt = await this.receiptRepository.findOne({ where: { id: job.receiptId } });
      if (!receipt) {
        job.status = ReceiptJobStatus.FAILED;
        job.error = 'Receipt not found';
        await this.jobRepository.save(job);
        return null;
      }

      const filePath = receipt.attachmentPaths?.[0];
      if (!filePath) {
        receipt.status = ReceiptStatus.FAILED;
        job.status = ReceiptJobStatus.FAILED;
        job.error = 'Receipt file not found';
        await this.receiptRepository.save(receipt);
        await this.jobRepository.save(job);
        return receipt;
      }

      const fileBuffer = await fs.readFile(filePath);
      const mimeType = receipt.metadata?.attachments?.[0]?.mimeType || 'application/octet-stream';
      const isPdf = mimeType === 'application/pdf' || filePath.toLowerCase().endsWith('.pdf');
      const context = {
        fileNameHint: receipt.subject,
        ocrLanguages: this.resolveOcrLanguages(receipt.language, job.payload.historyId),
        // Taken for a statement, a photographed receipt with a total would be booked as income.
        scanType: 'receipt' as const,
      };

      job.progress = 35;
      await this.jobRepository.save(job);

      // A structured e-invoice is read from its XML: the XML is the invoice,
      // and its figures need no OCR or guessing.
      const einvoice = await readEInvoice(fileBuffer, mimeType, filePath);
      const parsed = einvoice
        ? parsedDocumentOf(einvoice.invoice)
        : isPdf
          ? await this.extractor.extractFromPdf(fileBuffer, context)
          : await this.extractor.extractFromImage(fileBuffer, mimeType, context);

      job.progress = 70;
      await this.jobRepository.save(job);

      receipt.parsedData = {
        amount: parsed.totalAmount,
        currency: parsed.currency,
        vendor: parsed.vendor,
        merchantAddress: parsed.merchantAddress,
        date: parsed.date instanceof Date ? formatDay(parsed.date) : undefined,
        tax: parsed.tax,
        taxRate: parsed.taxRate,
        subtotal: parsed.subtotal,
        lineItems: parsed.lineItems,
        ...(parsed.draftLineItems?.length ? { draftLineItems: parsed.draftLineItems } : {}),
        transactionType: parsed.transactionType,
        confidence: parsed.confidence,
        validationIssues: parsed.validationIssues,
        ...(einvoice ? { einvoice: summarizeEInvoice(einvoice.invoice) } : {}),
      };
      receipt.taxAmount = parsed.tax == null ? null : roundToScale(parsed.tax, parsed.currency);
      receipt.language = this.normalizeStoredLanguage(receipt.language ?? job.payload.historyId);
      receipt.extractionMethod = parsed.extractionMethod;
      receipt.confidence = parsed.confidence;

      if (!(isPdf || einvoice)) {
        await this.captureExifLocation(receipt, fileBuffer);
      }
      await this.locationService.applyAutoLocation(receipt);

      const reviewReasons: string[] = [];
      if (typeof parsed.totalAmount === 'number' && Number.isFinite(parsed.totalAmount)) {
        const potentialDuplicates = await this.duplicateService.findPotentialDuplicates(receipt);
        if (potentialDuplicates.length > 0) {
          receipt.metadata = {
            ...receipt.metadata,
            potentialDuplicates: potentialDuplicates.map(item => item.id),
          };
          receipt.status = ReceiptStatus.NEEDS_REVIEW;
          reviewReasons.push('possible_duplicate');
        } else {
          receipt.status = ReceiptStatus.DRAFT;
        }
      } else {
        receipt.status = ReceiptStatus.NEEDS_REVIEW;
        reviewReasons.push('missing_amount');
      }

      await this.categoryService.categorize(receipt);

      // The bank row this receipt documents, if one is already imported.
      await this.matchService?.suggest(receipt);

      const savedReceipt = await this.receiptRepository.save(receipt);

      // Kept for a person to fill in, with the note saying so; the reading itself failed.
      const notRead = parsed.validationIssues.includes(NOT_READ_NOTE);
      job.status = notRead ? ReceiptJobStatus.FAILED : ReceiptJobStatus.COMPLETED;
      job.progress = 100;
      job.result = { receiptId: savedReceipt.id };
      job.error = notRead ? 'The receipt could not be read' : null;
      await this.jobRepository.save(job);

      if (reviewReasons.length > 0) {
        this.eventEmitter?.emit('receipt.needs_review', {
          workspaceId: savedReceipt.workspaceId,
          receiptId: savedReceipt.id,
          source: savedReceipt.source,
          reasons: reviewReasons,
        } satisfies ReceiptNeedsReviewEvent);
      }

      this.logger.log(`Processed receipt ${savedReceipt.id}`);
      return savedReceipt;
    } catch (error) {
      this.logger.error(`Failed to process receipt job ${job.id}`, error as Error);

      if (receipt) {
        receipt.status = ReceiptStatus.FAILED;
        await this.receiptRepository.save(receipt);
      }

      job.status = ReceiptJobStatus.FAILED;
      job.error = error instanceof Error ? error.message : String(error);
      await this.jobRepository.save(job);
      return receipt;
    }
  }

  // Where the photo was taken beats where it was uploaded from, so a GPS tag in
  // the file replaces the device point sent with the request.
  private async captureExifLocation(receipt: Receipt, fileBuffer: Buffer): Promise<void> {
    const exifPoint = await readExifGps(fileBuffer);
    if (!exifPoint) {
      return;
    }

    receipt.metadata = {
      ...receipt.metadata,
      captureLocation: { ...exifPoint, source: 'exif', capturedAt: new Date().toISOString() },
    };
  }

  private resolveOcrLanguages(language?: string | null, fallback?: string): string[] | undefined {
    const raw = language ?? fallback;
    if (!raw || raw === 'auto') {
      return undefined;
    }

    return raw
      .split('+')
      .map(value => value.trim())
      .filter(Boolean);
  }

  private normalizeStoredLanguage(language?: string | null): string | null {
    if (!language || language === 'auto') {
      return null;
    }

    return language;
  }
}
