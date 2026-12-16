import { once } from 'node:events';
import { createWriteStream, promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buffer } from 'node:stream/consumers';
import { pipeline } from 'node:stream/promises';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ZipArchive } from 'archiver';
import { In, type Repository, type SelectQueryBuilder } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { FileStorageService } from '../../common/services/file-storage.service';
import {
  PRIVACY_VIEWER_PARAM,
  readablePrivateSql,
} from '../../common/utils/transaction-privacy.util';
import type { ExportDocumentsBody } from '../../contracts';
import { Receipt } from '../../entities/receipt.entity';
import { BankName, Statement } from '../../entities/statement.entity';
import { BANK_DISPLAY_NAMES } from '../dashboard/bank-display-names';
import {
  type ArchivedDocument,
  dayOf,
  documentArchiveNames,
  fileStem,
} from './helpers/document-archive-names';
import { dateOnly } from './statement-date-only.util';

/** A file to pack, read only when its turn comes. */
interface ArchivedFile extends ArchivedDocument {
  read: () => Promise<Buffer>;
}

const IDS_PER_QUERY = 500;

/**
 * Rows that must not leave with a document: another member's private ones. "Is
 * not true", so a private row without an owner, or a viewer who is no member
 * (an API key), hides it too: plain NOT would answer null and let it through.
 */
const HIDDEN_ROW_SQL = `${readablePrivateSql('hidden')} IS NOT TRUE`;

/**
 * A receipt's rows: the one it is attached to with its split parts, and its
 * scan's own. Looked up one by one, as a single OR could use no index.
 */
const receiptHoldsHiddenRowSql = (receipt: string): string =>
  `(${[
    `hidden.id = ${receipt}.transaction_id`,
    `hidden.statement_id = ${receipt}.statement_id`,
    `hidden.split_group_id = (
       SELECT booked.split_group_id FROM transactions booked
        WHERE booked.id = ${receipt}.transaction_id
          AND booked.workspace_id = ${receipt}.workspace_id)`,
  ]
    .map(
      row => `EXISTS (
  SELECT 1 FROM transactions hidden
   WHERE hidden.workspace_id = ${receipt}.workspace_id
     AND ${row}
     AND ${HIDDEN_ROW_SQL})`,
    )
    .join(' OR ')})`;

/**
 * The files of chosen documents as one ZIP, in folders by month and vendor.
 * Every id is looked up in the caller's workspace; a trashed document, or one
 * holding a row another member keeps private, stays out and counts as missing.
 */
@Injectable()
export class DocumentArchiveService {
  private readonly logger = new Logger(DocumentArchiveService.name);

  constructor(
    @InjectRepository(Statement)
    private readonly statementRepository: Repository<Statement>,
    @InjectRepository(Receipt)
    private readonly receiptRepository: Repository<Receipt>,
    private readonly fileStorageService: FileStorageService,
  ) {}

  /**
   * Writes the archive to a folder of its own, which the caller removes. Built
   * before it is sent, so the answer can say how many files are missing. Stops,
   * and leaves nothing behind, once `cancelled` fires.
   */
  async build(
    workspaceId: string,
    viewerMemberId: string | null,
    ids: ExportDocumentsBody,
    cancelled?: AbortSignal,
  ): Promise<{ folder: string; file: string; missing: number }> {
    const statementIds = [...new Set(ids.statementIds)];
    const receiptIds = [...new Set(ids.receiptIds)];
    const statements = await this.visible(statementIds, chunk =>
      this.statementQuery(workspaceId, viewerMemberId, chunk),
    );
    const receipts = await this.visible(receiptIds, chunk =>
      this.receiptQuery(workspaceId, viewerMemberId, chunk),
    );
    const files = [
      ...receipts.flatMap(receipt => this.receiptFiles(receipt)),
      ...statements.map(statement => this.statementFile(statement)),
    ];
    const withoutFile = receipts.filter(receipt => !receipt.attachmentPaths?.length).length;
    const left =
      statementIds.length - statements.length + receiptIds.length - receipts.length + withoutFile;

    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'documents-'));
    try {
      const file = path.join(folder, 'documents.zip');
      const packed = await this.pack(files, file, cancelled);
      if (packed === 0) {
        throw new NotFoundException(appError('FILE_CONTENT_UNAVAILABLE'));
      }
      return { folder, file, missing: left + files.length - packed };
    } catch (error) {
      await fs.rm(folder, { recursive: true, force: true });
      throw error;
    }
  }

  /** One file at a time, so a large selection is never in memory whole. Answers how many got in. */
  private async pack(
    files: ArchivedFile[],
    target: string,
    cancelled?: AbortSignal,
  ): Promise<number> {
    const nameOf = documentArchiveNames();
    // Stored, not compressed: PDFs and photos hardly shrink, and the proxy in
    // front waits only so long for the first byte.
    const archive = new ZipArchive({ store: true });
    const written = pipeline(archive, createWriteStream(target), { signal: cancelled });
    // Read below; a full disk while a file is being read must not be an unhandled rejection.
    written.catch(() => undefined);
    let packed = 0;
    for (const file of files) {
      cancelled?.throwIfAborted();
      const content = await file.read().catch((error: unknown) => {
        this.logger.warn(
          `Documents ZIP: a file could not be read: ${error instanceof Error ? error.name : 'unknown error'}`,
        );
        return null;
      });
      if (!content) {
        continue;
      }
      const added = once(archive, 'entry');
      archive.append(content, { name: nameOf(file) });
      await Promise.race([added, written]);
      packed += 1;
    }
    await Promise.all([archive.finalize(), written]);
    return packed;
  }

  /** The documents the query answers, in the order they were asked for. */
  private async visible<T extends { id: string }>(
    ids: string[],
    query: (chunk: string[]) => SelectQueryBuilder<T>,
  ): Promise<T[]> {
    const found = new Map<string, T>();
    for (let start = 0; start < ids.length; start += IDS_PER_QUERY) {
      for (const document of await query(ids.slice(start, start + IDS_PER_QUERY)).getMany()) {
        found.set(document.id, document);
      }
    }
    return ids.flatMap(id => found.get(id) ?? []);
  }

  private statementQuery(workspaceId: string, viewerMemberId: string | null, ids: string[]) {
    return (
      this.statementRepository
        .createQueryBuilder('statement')
        .where({ workspaceId, id: In(ids) })
        .andWhere('statement.deletedAt IS NULL')
        .andWhere(
          `NOT EXISTS (
          SELECT 1 FROM transactions hidden
           WHERE hidden.workspace_id = statement.workspace_id
             AND hidden.statement_id = statement.id
             AND ${HIDDEN_ROW_SQL})`,
          { [PRIVACY_VIEWER_PARAM]: viewerMemberId },
        )
        // A scan's statement is the receipt's file under another id.
        .andWhere(
          `NOT EXISTS (
          SELECT 1 FROM receipts scanned
           WHERE scanned.workspace_id = statement.workspace_id
             AND scanned.statement_id = statement.id
             AND ${receiptHoldsHiddenRowSql('scanned')})`,
        )
    );
  }

  private receiptQuery(workspaceId: string, viewerMemberId: string | null, ids: string[]) {
    return this.receiptRepository
      .createQueryBuilder('receipt')
      .where({ workspaceId, id: In(ids) })
      .andWhere(`NOT ${receiptHoldsHiddenRowSql('receipt')}`, {
        [PRIVACY_VIEWER_PARAM]: viewerMemberId,
      });
  }

  private receiptFiles(receipt: Receipt): ArchivedFile[] {
    return (receipt.attachmentPaths ?? []).map(stored => ({
      day: dayOf(receipt.parsedData?.date),
      vendor: receipt.parsedData?.vendor?.trim() || fileStem(receipt.subject),
      extension: path.extname(stored),
      read: async () => {
        // Null for a path outside the uploads folder, as for a file that is gone.
        const file = this.fileStorageService.resolveFilePath(stored);
        if (!file) {
          throw new NotFoundException(appError('FILE_CONTENT_UNAVAILABLE'));
        }
        return fs.readFile(file);
      },
    }));
  }

  private statementFile(statement: Statement): ArchivedFile {
    const details = statement.parsingDetails;
    const merchant = details?.importPreview?.merchant;
    const bank =
      statement.bankName === BankName.OTHER
        ? details?.metadataExtracted?.institution?.trim()
        : BANK_DISPLAY_NAMES[statement.bankName];
    return {
      day: dateOnly(statement.statementDateTo ?? statement.statementDateFrom) ?? null,
      vendor:
        (typeof merchant === 'string' && merchant.trim()) || bank || fileStem(statement.fileName),
      extension: path.extname(statement.fileName),
      read: async () =>
        buffer((await this.fileStorageService.getStatementFileStream(statement)).stream),
    };
  }
}
