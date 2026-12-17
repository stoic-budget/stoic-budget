import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { ClassificationService } from '../classification/services/classification.service';
import type { TransactionsImportedEvent } from '../notifications/events/notification-events';
import { TaxAssignmentService } from '../tax/tax-assignment.service';
import { fileTransfersByPayee } from './crypto-transfer-filing';

/**
 * A synced transfer to an address the user named lands on that payee as it is
 * written (`TransactionPayeeSubscriber`); this files it by the payee's
 * category, as a bank row of a known payee is filed on import.
 */
@Injectable()
export class CryptoNamedTransfersListener {
  private readonly logger = new Logger(CryptoNamedTransfersListener.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly classification: ClassificationService,
    private readonly tax: TaxAssignmentService,
  ) {}

  @OnEvent('transactions.imported')
  async onImported(event: TransactionsImportedEvent): Promise<void> {
    if (event.source !== 'crypto_sync') {
      return;
    }
    await fileTransfersByPayee(
      this.dataSource.manager,
      { classification: this.classification, tax: this.tax },
      event.workspaceId,
      event.transactionIds,
    ).catch(error => this.logger.warn(`Filing synced transfers by payee failed: ${error}`));
  }
}
