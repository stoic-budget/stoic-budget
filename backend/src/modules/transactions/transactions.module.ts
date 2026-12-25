import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User, WorkspaceMember } from '../../entities';
import { Budget } from '../../entities/budget.entity';
import { Category } from '../../entities/category.entity';
import { Payee } from '../../entities/payee.entity';
import { Statement } from '../../entities/statement.entity';
import { Tag } from '../../entities/tag.entity';
import { Transaction } from '../../entities/transaction.entity';
import { TransactionAttachment } from '../../entities/transaction-attachment.entity';
import { TransferPairRejection } from '../../entities/transfer-pair-rejection.entity';
import { Wallet } from '../../entities/wallet.entity';
import { Workspace } from '../../entities/workspace.entity';
import { AuditModule } from '../audit/audit.module';
import { ClassificationModule } from '../classification/classification.module';
import { ExchangeRatesModule } from '../exchange-rates/exchange-rates.module';
import { OwedToMeModule } from '../owed-to-me/owed-to-me.module';
import { PayPeriodModule } from '../pay-period/pay-period.module';
import { PayeesModule } from '../payees/payees.module';
import { TaxModule } from '../tax/tax.module';
import { CrossStatementDeduplicationService } from './services/cross-statement-deduplication.service';
import { ListedRowBudgetsService } from './services/listed-row-budgets.service';
import { ManualRowDuplicateService } from './services/manual-row-duplicate.service';
import { ReimbursementService } from './services/reimbursement.service';
import { TransactionActivityUndoService } from './services/transaction-activity-undo.service';
import { TransactionAttachmentSweeperService } from './services/transaction-attachment-sweeper.service';
import { TransactionAttachmentsService } from './services/transaction-attachments.service';
import { TransactionBulkAnnotateService } from './services/transaction-bulk-annotate.service';
import { TransactionCommentEditService } from './services/transaction-comment-edit.service';
import { TransactionDeleteService } from './services/transaction-delete.service';
import { TransactionFingerprintService } from './services/transaction-fingerprint.service';
import { TransactionHistoryService } from './services/transaction-history.service';
import { TransactionHomeValueService } from './services/transaction-home-value.service';
import { TransactionTagHistoryService } from './services/transaction-tag-history.service';
import { TransactionTagsService } from './services/transaction-tags.service';
import { TransactionTotalsService } from './services/transaction-totals.service';
import { TransactionsOverviewService } from './services/transactions-overview.service';
import { TransferFeeService } from './services/transfer-fee.service';
import { TransferPairingService } from './services/transfer-pairing.service';
import { TransferToAccountService } from './services/transfer-to-account.service';
import { TransactionAttachmentsController } from './transaction-attachments.controller';
import { TransactionBulkController } from './transaction-bulk.controller';
import { TransactionDeleteController } from './transaction-delete.controller';
import { TransactionDuplicatesController } from './transaction-duplicates.controller';
import { TransactionHistoryController } from './transaction-history.controller';
import { TransactionHomeValueController } from './transaction-home-value.controller';
import { TransactionPairingController } from './transaction-pairing.controller';
import { TransactionTagsController } from './transaction-tags.controller';
import { TransactionsController } from './transactions.controller';
import { TransactionsService } from './transactions.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Budget,
      Transaction,
      Statement,
      User,
      WorkspaceMember,
      Category,
      Tag,
      TransactionAttachment,
      Wallet,
      Payee,
      TransferPairRejection,
      Workspace,
    ]),
    AuditModule,
    ClassificationModule,
    ExchangeRatesModule,
    TaxModule,
    PayeesModule,
    OwedToMeModule,
    PayPeriodModule,
  ],
  controllers: [
    TransactionsController,
    TransactionAttachmentsController,
    TransactionDeleteController,
    TransactionHomeValueController,
    TransactionPairingController,
    TransactionHistoryController,
    TransactionBulkController,
    TransactionTagsController,
    TransactionDuplicatesController,
  ],
  providers: [
    TransactionsService,
    CrossStatementDeduplicationService,
    ManualRowDuplicateService,
    TransactionFingerprintService,
    TransactionTagsService,
    TransactionAttachmentsService,
    TransactionAttachmentSweeperService,
    TransactionDeleteService,
    TransferPairingService,
    ReimbursementService,
    TransferToAccountService,
    TransferFeeService,
    TransactionsOverviewService,
    ListedRowBudgetsService,
    TransactionTotalsService,
    TransactionHomeValueService,
    TransactionHistoryService,
    TransactionBulkAnnotateService,
    TransactionTagHistoryService,
    TransactionCommentEditService,
    TransactionActivityUndoService,
  ],
  exports: [
    TransactionsService,
    CrossStatementDeduplicationService,
    ManualRowDuplicateService,
    TransactionFingerprintService,
    TransferPairingService,
    TransactionAttachmentsService,
    TransactionDeleteService,
    ListedRowBudgetsService,
  ],
})
export class TransactionsModule {}
