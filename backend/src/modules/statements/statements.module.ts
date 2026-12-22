import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FileStorageService } from '../../common/services/file-storage.service';
import { IdempotencyService } from '../../common/services/idempotency.service';
import { Category, TaxRate, User, Wallet, WorkspaceMember } from '../../entities';
import { IdempotencyKey } from '../../entities/idempotency-key.entity';
import { Receipt } from '../../entities/receipt.entity';
import { Statement } from '../../entities/statement.entity';
import { Transaction } from '../../entities/transaction.entity';
import { AuditModule } from '../audit/audit.module';
import { ClassificationModule } from '../classification/classification.module';
import { GoalsModule } from '../goals/goals.module';
import { ParsingModule } from '../parsing/parsing.module';
import { ReceiptsModule } from '../receipts/receipts.module';
import { TaxModule } from '../tax/tax.module';
import { WorkspaceCurrencyModule } from '../workspaces/workspace-currency.module';
import { DocumentArchiveController } from './document-archive.controller';
import { DocumentArchiveService } from './document-archive.service';
import { DroppedSampleService } from './dropped-sample.service';
import { ManualExpenseService } from './manual-expense.service';
import { RecentManualEntriesService } from './recent-manual-entries.service';
import { ReceiptStatementService } from './services/receipt-statement.service';
import { ScanUploadService } from './services/scan-upload.service';
import { StatementStageService } from './services/statement-stage.service';
import { SmsTransactionService } from './sms-transaction.service';
import { SmsTransactionsController } from './sms-transactions.controller';
import { StatementCopiesController } from './statement-copies.controller';
import { StatementFilesService } from './statement-files.service';
import { StatementListService } from './statement-list.service';
import { StatementRowsController } from './statement-rows.controller';
import { StatementRowsService } from './statement-rows.service';
import { StatementTeachController } from './statement-teach.controller';
import { StatementTrashService } from './statement-trash.service';
import { StatementUploadService } from './statement-upload.service';
import { StatementUploadsController } from './statement-uploads.controller';
import { StatementsController } from './statements.controller';
import { StatementsService } from './statements.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Statement,
      Receipt,
      Transaction,
      User,
      WorkspaceMember,
      IdempotencyKey,
      Category,
      TaxRate,
      Wallet,
    ]),
    AuditModule,
    ClassificationModule,
    GoalsModule,
    ParsingModule,
    TaxModule,
    ReceiptsModule,
    WorkspaceCurrencyModule,
  ],
  controllers: [
    StatementUploadsController,
    DocumentArchiveController,
    StatementsController,
    StatementTeachController,
    StatementRowsController,
    StatementCopiesController,
    SmsTransactionsController,
  ],
  providers: [
    StatementsService,
    StatementRowsService,
    StatementFilesService,
    DocumentArchiveService,
    StatementTrashService,
    ManualExpenseService,
    RecentManualEntriesService,
    SmsTransactionService,
    StatementUploadService,
    DroppedSampleService,
    StatementListService,
    ReceiptStatementService,
    ScanUploadService,
    StatementStageService,
    FileStorageService,
    IdempotencyService,
  ],
  exports: [StatementsService, ReceiptStatementService, FileStorageService, SmsTransactionService],
})
export class StatementsModule {}
