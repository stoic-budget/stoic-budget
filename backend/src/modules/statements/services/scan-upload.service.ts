import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, type Repository } from 'typeorm';
import type { CaptureLocation } from '../../../common/utils/capture-location.util';
import { calculateFileHash } from '../../../common/utils/file-hash.util';
import {
  assertReceiptFileSupported,
  unlinkAll,
  validateFiles,
} from '../../../common/utils/file-validator.util';
import {
  jpegFromHeic,
  removeHeicOriginals,
  withHeicOriginals,
} from '../../../common/utils/heic-to-jpeg.util';
import { Statement } from '../../../entities/statement.entity';
import type { User } from '../../../entities/user.entity';
import { rejectBrokerReports } from '../../entity-imports/broker/broker-statement';
import { isBankStatementScan } from '../../parsing/helpers/scan-statement.helper';
import { ParserFactoryService } from '../../parsing/services/parser-factory.service';
import { StatementsService } from '../statements.service';
import { ReceiptStatementService } from './receipt-statement.service';

/**
 * The scan is the one place files come in. A bank statement among them is
 * parsed for every transaction it lists; anything else is read as a receipt
 * or an invoice. Results come back in the order the files were sent.
 */
@Injectable()
export class ScanUploadService {
  constructor(
    @InjectRepository(Statement)
    private readonly statementRepository: Repository<Statement>,
    private readonly statementsService: StatementsService,
    private readonly receiptStatementService: ReceiptStatementService,
    private readonly parserFactory: ParserFactoryService,
  ) {}

  async upload(params: {
    user: User;
    workspaceId: string;
    files: Express.Multer.File[];
    language?: string;
    captureLocation?: CaptureLocation;
    /** Told once per file that was already filed: it comes back as that document. */
    onAlreadyFiled?: (statementId: string) => void;
  }): Promise<Statement[]> {
    const { files, onAlreadyFiled } = params;
    let isStatement: boolean[];
    // A broker's report: no statement, no receipt, but trades (Investments).
    await rejectBrokerReports(files);
    try {
      // A HEIC photo is read as the JPEG made from it, statement or receipt alike.
      for (const file of files) await jpegFromHeic(file);
      isStatement = await Promise.all(
        files.map(file => isBankStatementScan(file, this.parserFactory)),
      );
      for (const [index, file] of files.entries()) {
        if (isStatement[index]) {
          await validateFiles([file]);
        } else {
          assertReceiptFileSupported(file);
        }
      }
    } catch (error) {
      await unlinkAll(withHeicOriginals(files));
      throw error;
    }

    const results: Statement[] = [];
    for (const [index, file] of files.entries()) {
      if (isStatement[index]) {
        results.push(
          await this.uploadStatement(params.user, params.workspaceId, file, onAlreadyFiled),
        );
        // A statement keeps one file, the JPEG it was read from; the HEIC behind it goes.
        await removeHeicOriginals([file]);
      } else {
        // Looked up first: the scan hands the earlier document back without saying so.
        const filed = await this.statementRepository.findOne({
          where: {
            workspaceId: params.workspaceId,
            fileHash: await calculateFileHash(file.path),
            deletedAt: IsNull(),
          },
        });
        const scanned = await this.receiptStatementService.createFromReceiptScan({
          ...params,
          files: [file],
        });
        // Not when the file was read again because its first reading failed.
        if (filed && scanned[0]?.id === filed.id) {
          onAlreadyFiled?.(filed.id);
          // The receipt scan drops the copy it was sent; the HEIC behind it goes too.
          await removeHeicOriginals([file]);
        }
        results.push(...scanned);
      }
    }
    return results;
  }

  /**
   * The same statement again is the one already filed, as for receipts: the
   * scan hands it back instead of refusing the upload. A trashed copy does not
   * count, so a statement deleted from the list can be uploaded again.
   */
  private async uploadStatement(
    user: User,
    workspaceId: string,
    file: Express.Multer.File,
    onAlreadyFiled?: (statementId: string) => void,
  ): Promise<Statement> {
    try {
      return await this.statementsService.create(user, workspaceId, file);
    } catch (error) {
      const duplicateId = duplicateStatementIdOf(error);
      const duplicate = duplicateId
        ? await this.statementRepository.findOne({ where: { id: duplicateId, workspaceId } })
        : null;
      if (!duplicate) {
        throw error;
      }
      const filed = duplicate.deletedAt
        ? await this.statementRepository.findOne({
            where: { workspaceId, fileHash: duplicate.fileHash, deletedAt: IsNull() },
          })
        : duplicate;
      if (!filed) {
        return this.statementsService.create(user, workspaceId, file, undefined, undefined, true);
      }
      await unlinkAll([file]);
      onAlreadyFiled?.(filed.id);
      return filed;
    }
  }
}

function duplicateStatementIdOf(error: unknown): string | null {
  if (!(error instanceof ConflictException)) {
    return null;
  }
  const response = error.getResponse();
  const id =
    typeof response === 'object' && response !== null && 'duplicateStatementId' in response
      ? response.duplicateStatementId
      : null;
  return typeof id === 'string' ? id : null;
}
