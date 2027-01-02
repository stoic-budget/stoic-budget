import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, type Repository } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { EntityType } from '../../../entities/audit-event.entity';
import { Statement } from '../../../entities/statement.entity';
import { Transaction } from '../../../entities/transaction.entity';
import { AUDIT_ROLLED_BACK, type AuditRolledBackEvent } from '../../audit/audit-rolled-back.event';
import { CrossStatementDeduplicationService } from '../../transactions/services/cross-statement-deduplication.service';
import { TransferPairingService } from '../../transactions/services/transfer-pairing.service';
import { flagStatementLookAlikes } from '../helpers/cross-statement-repeats.helper';
import { pairStatementTransfers } from '../helpers/statement-transfer-pairing.helper';
import { STATEMENTS_RESTORED, type StatementsRestoredEvent } from '../statements-restored.event';

/**
 * A statement trashed while it was parsed had its look-alike pass and its
 * transfer pairing run against rows the trash had already taken out, so
 * neither saw them. Both run again once it is back.
 */
@Injectable()
export class RestoredImportService {
  private readonly logger = new Logger(RestoredImportService.name);

  constructor(
    @InjectRepository(Statement)
    private readonly statementRepository: Repository<Statement>,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    private readonly dedupe: CrossStatementDeduplicationService,
    private readonly pairing: TransferPairingService,
  ) {}

  @OnEvent(STATEMENTS_RESTORED)
  async finish({ statementIds }: StatementsRestoredEvent): Promise<void> {
    const restored = await this.statementRepository.find({
      where: { id: In([...statementIds]), deletedAt: IsNull() },
    });
    for (const statement of restored) {
      if (!statement.parsingDetails?.trashedWhileParsed) continue;
      await flagStatementLookAlikes(
        this.dedupe,
        this.transactionRepository,
        statement,
        this.logger,
      );
      const { trashedWhileParsed: _done, ...parsingDetails } = statement.parsingDetails;
      statement.parsingDetails = parsingDetails;
      await pairStatementTransfers(this.pairing, statement, this.logger);
      await this.statementRepository.update(
        { id: statement.id, workspaceId: statement.workspaceId as string },
        { parsingDetails: statement.parsingDetails } as QueryDeepPartialEntity<Statement>,
      );
    }
  }

  /** Undoing a statement's trash from the activity log restores it too. */
  @OnEvent(AUDIT_ROLLED_BACK)
  async finishRolledBack({ entityType, entityId }: AuditRolledBackEvent): Promise<void> {
    if (entityType === EntityType.STATEMENT) {
      await this.finish({ statementIds: [entityId] });
    }
  }
}
