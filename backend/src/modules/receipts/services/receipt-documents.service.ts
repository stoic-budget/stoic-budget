import { randomUUID } from 'node:crypto';
import * as os from 'node:os';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Cache } from 'cache-manager';
import * as fs from 'fs';
import * as path from 'path';
import { Repository } from 'typeorm';
import { visibleTagSql } from '../../../common/utils/tag-privacy.util';
import {
  snapThumbnailWidth,
  THUMBNAIL_CACHE_TTL_MS,
} from '../../../common/utils/thumbnail-cache.util';
import { runExecutable } from '../../../common/utils/thumbnail-command.util';
import { PRIVACY_VIEWER_PARAM } from '../../../common/utils/transaction-privacy.util';
import { resolveInUploadsDir, resolveUploadsDir } from '../../../common/utils/uploads.util';
import type { ReceiptDocumentsQuery } from '../../../contracts';
import { Category, Receipt, ReceiptSource, ReceiptStatus } from '../../../entities';
import {
  hiddenRowParams,
  readableReceiptIds,
  receiptHoldsHiddenRowSql,
} from '../../statements/document-visibility';
import { SUBSCRIPTION_RECEIPT_SQL } from '../../subscriptions/subscription-documents.sql';
import { attachReceiptCategories } from '../helpers/attach-receipt-categories';
import { scaleReceiptImage } from '../helpers/scale-receipt-image';

const AMOUNT_PRESENT_SQL = "NULLIF(TRIM(receipt.parsed_data->>'amount'), '') IS NOT NULL";
const AMOUNT_MISSING_SQL = "NULLIF(TRIM(receipt.parsed_data->>'amount'), '') IS NULL";

export type ReceiptThumbnail =
  | { kind: 'image'; mimeType: string; data: Buffer }
  | { kind: 'missing'; error: string }
  | { kind: 'failed' };

const inferMimeTypeFromPath = (filePath: string): string => {
  const extension = path.extname(filePath).toLowerCase();
  switch (extension) {
    case '.pdf':
      return 'application/pdf';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.png':
      return 'image/png';
    case '.webp':
      return 'image/webp';
    case '.bmp':
      return 'image/bmp';
    case '.tif':
    case '.tiff':
      return 'image/tiff';
    default:
      return 'application/octet-stream';
  }
};

/** The receipts the Documents list, analytics and the receipt previews read. */
@Injectable()
export class ReceiptDocumentsService {
  private readonly logger = new Logger(ReceiptDocumentsService.name);
  private readonly scaling = new Map<string, Promise<ReceiptThumbnail>>();

  constructor(
    @Inject(CACHE_MANAGER)
    private readonly cacheManager: Cache,
    @InjectRepository(Receipt)
    private readonly receiptRepository: Repository<Receipt>,
    @InjectRepository(Category)
    private readonly categoryRepository: Repository<Category>,
  ) {}

  async list(
    workspaceId: string,
    filter: ReceiptDocumentsQuery,
    viewerMemberId: string | null = null,
  ) {
    const {
      status,
      stage,
      categoryId,
      subscription,
      includeInvalid: includeInvalidReceipts = false,
      hasAmount: hasAmountFilter,
      includeLinkedScans: includeLinkedScanReceipts = false,
      limit = 50,
      offset: skip = 0,
    } = filter;

    const queryBuilder = this.receiptRepository
      .createQueryBuilder('receipt')
      // Another member's private tags are not shown.
      .leftJoinAndSelect('receipt.tags', 'tags', visibleTagSql('tags'), {
        [PRIVACY_VIEWER_PARAM]: viewerMemberId,
      })
      .where('receipt.workspaceId = :workspaceId', { workspaceId })
      .andWhere(
        `NOT ${receiptHoldsHiddenRowSql('receipt')}`,
        await hiddenRowParams(this.receiptRepository, workspaceId, viewerMemberId),
      )
      .orderBy('receipt.receivedAt', 'DESC');

    if (!includeInvalidReceipts) {
      queryBuilder.andWhere('receipt.status != :failedStatus', {
        failedStatus: ReceiptStatus.FAILED,
      });
    }

    if (hasAmountFilter === true) {
      queryBuilder.andWhere(AMOUNT_PRESENT_SQL);
    } else if (hasAmountFilter === false) {
      queryBuilder.andWhere(AMOUNT_MISSING_SQL);
    } else if (!(includeInvalidReceipts || status)) {
      // When browsing without an explicit status filter, hide receipts with no parsed amount
      // to reduce noise. When a status is explicitly requested (e.g. needs_review), show all.
      // A scan the user uploaded already has its statement, so the statements list keeps it
      // on request even without an amount; it shows there as needing review.
      if (includeLinkedScanReceipts) {
        queryBuilder.andWhere(
          `(${AMOUNT_PRESENT_SQL} OR (receipt.source = :scanSource AND receipt.statement_id IS NOT NULL))`,
          { scanSource: ReceiptSource.SCAN },
        );
      } else {
        queryBuilder.andWhere(AMOUNT_PRESENT_SQL);
      }
    }

    if (status) {
      queryBuilder.andWhere('receipt.status = :status', { status });
    }

    // The Submit and Approve pages list only receipts in their own stage.
    if (stage) {
      queryBuilder.andWhere('receipt.stage = :stage', { stage });
    }

    if (subscription) {
      queryBuilder.andWhere(SUBSCRIPTION_RECEIPT_SQL);
    }

    if (categoryId) {
      queryBuilder.leftJoin('receipt.transaction', 'transaction');

      if (categoryId === 'uncategorized' || categoryId === 'none') {
        queryBuilder.andWhere(
          "COALESCE(NULLIF(receipt.parsed_data ->> 'categoryId', ''), transaction.category_id::text) IS NULL",
        );
      } else {
        queryBuilder.andWhere(
          "(transaction.category_id = :categoryId OR receipt.parsed_data ->> 'categoryId' = :categoryId)",
          { categoryId },
        );
      }
    }

    const take = Math.min(limit, 100);

    const [receipts, total] = await queryBuilder.take(take).skip(skip).getManyAndCount();

    return {
      // The picked category lives in `parsedData.categoryId`; the list renders
      // its name, so it is resolved here rather than by every caller.
      receipts: await attachReceiptCategories(receipts, this.categoryRepository, workspaceId),
      total,
      limit: take,
      offset: skip,
    };
  }

  /** Whether the viewer may take the receipt's file: none of its rows is a row only another member can read. */
  async isReadable(id: string, workspaceId: string, viewerMemberId: string | null) {
    const ids = await readableReceiptIds(this.receiptRepository, workspaceId, [id], viewerMemberId);
    return ids.has(id);
  }

  async thumbnail(
    id: string,
    workspaceId: string,
    width: number | undefined,
    viewerMemberId: string | null,
  ): Promise<ReceiptThumbnail> {
    const receipt = await this.receiptRepository.findOne({ where: { id, workspaceId } });
    if (!(receipt && (await this.isReadable(id, workspaceId, viewerMemberId)))) {
      return { kind: 'missing', error: 'Receipt not found' };
    }

    const normalizedWidth = Number.isFinite(Number(width)) ? Math.round(Number(width)) : 200;
    const thumbnailWidth = snapThumbnailWidth(normalizedWidth);
    const cacheVersion = receipt.updatedAt?.getTime?.() ?? 0;
    const cacheKey = `receipts:thumbnail:${id}:${cacheVersion}:${thumbnailWidth}`;
    const cached = await this.cacheManager.get<string>(cacheKey);

    if (cached) {
      return { kind: 'image', mimeType: 'image/png', data: Buffer.from(cached, 'base64') };
    }

    const attachmentPath = await this.attachmentOnDisk(receipt);
    if (!attachmentPath) {
      return { kind: 'missing', error: 'No attachment found' };
    }

    const attachmentFileName = path.basename(attachmentPath);
    const attachmentMeta = receipt.metadata?.attachments?.find(
      attachment => attachment.filename === attachmentFileName,
    );
    const mimeType = attachmentMeta?.mimeType || inferMimeTypeFromPath(attachmentPath);

    if (mimeType.startsWith('image/')) {
      return this.imageThumbnail(id, attachmentPath, mimeType, thumbnailWidth, `${cacheKey}:webp`);
    }

    if (!attachmentPath.toLowerCase().endsWith('.pdf')) {
      return { kind: 'missing', error: 'No PDF attachment found' };
    }

    // Named by the server, not the request: nothing from the URL reaches the file system.
    const thumbnailPath = path.join(os.tmpdir(), `receipt-thumbnail-${randomUUID()}.png`);
    try {
      const scriptPath = path.join(__dirname, '../../../../scripts/generate-thumbnail.py');
      await runExecutable('python3', [
        scriptPath,
        attachmentPath,
        thumbnailPath,
        String(thumbnailWidth),
      ]);

      const thumbnailData = await fs.promises.readFile(thumbnailPath);
      await this.cacheManager.set(
        cacheKey,
        thumbnailData.toString('base64'),
        THUMBNAIL_CACHE_TTL_MS,
      );
      return { kind: 'image', mimeType: 'image/png', data: thumbnailData };
    } catch (error) {
      this.logger.error(`Thumbnail generation error for receipt ${id}:`, error);
      return { kind: 'failed' };
    } finally {
      try {
        await fs.promises.unlink(thumbnailPath);
      } catch {
        // ignore cleanup errors
      }
    }
  }

  /** A photo at the width asked for, so a list row does not download the whole picture. */
  private async imageThumbnail(
    id: string,
    attachmentPath: string,
    mimeType: string,
    width: number,
    cacheKey: string,
  ): Promise<ReceiptThumbnail> {
    const cached = await this.cacheManager.get<string>(cacheKey);
    if (cached) {
      return { kind: 'image', mimeType: 'image/webp', data: Buffer.from(cached, 'base64') };
    }
    // Requests for the same thumbnail while it is being made wait for that one.
    const pending = this.scaling.get(cacheKey);
    if (pending) return pending;
    const job = this.scaleAndCache(id, attachmentPath, mimeType, width, cacheKey).finally(() =>
      this.scaling.delete(cacheKey),
    );
    this.scaling.set(cacheKey, job);
    return job;
  }

  private async scaleAndCache(
    id: string,
    attachmentPath: string,
    mimeType: string,
    width: number,
    cacheKey: string,
  ): Promise<ReceiptThumbnail> {
    // Read once its turn to be scaled comes: a request still waiting holds no file.
    const read: { original?: Buffer; error?: unknown } = {};
    const scaled = await scaleReceiptImage(async () => {
      try {
        read.original = await fs.promises.readFile(attachmentPath);
      } catch (error) {
        read.error = error;
        throw error;
      }
      return read.original;
    }, width);
    if (!scaled) {
      if (read.original) return { kind: 'image', mimeType, data: read.original };
      this.logger.error(`Failed to read receipt image thumbnail for ${id}:`, read.error);
      return { kind: 'failed' };
    }
    await this.cacheManager.set(cacheKey, scaled.data.toString('base64'), THUMBNAIL_CACHE_TTL_MS);
    return { kind: 'image', ...scaled };
  }

  private async attachmentOnDisk(receipt: Receipt): Promise<string | null> {
    const storedPath = (receipt.attachmentPaths || []).find(Boolean);
    if (!storedPath) {
      return null;
    }
    // NULL when the stored path points outside the uploads directory.
    const uploadsDir = resolveUploadsDir();
    const resolvedPath = resolveInUploadsDir(
      path.isAbsolute(storedPath) ? storedPath : path.join(uploadsDir, storedPath),
      path.resolve(uploadsDir),
    );
    if (!resolvedPath) {
      return null;
    }
    try {
      await fs.promises.access(resolvedPath, fs.constants.R_OK);
      return resolvedPath;
    } catch {
      return null;
    }
  }
}
