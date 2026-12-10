import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FileStorageService } from '../../common/services/file-storage.service';
import { IdempotencyService } from '../../common/services/idempotency.service';
import { Category, TaxRate, User, Wallet, WorkspaceMember } from '../../entities';
import { IdempotencyKey } from '../../entities/idempotency-key.entity';
import { Statement } from '../../entities/statement.entity';
import { Transaction } from '../../entities/transaction.entity';
import { AuditModule } from '../audit/audit.module';
import { ClassificationModule } from '../classification/classification.module';
import { ParsingModule } from '../parsing/parsing.module';
import { ReceiptsModule } from '../receipts/receipts.module';
import { TaxModule } from '../tax/tax.module';
import { WorkspaceCurrencyModule } from '../workspaces/workspace-currency.module';
import { DroppedSampleService } from './dropped-sample.service';
import { ManualExpenseService } from './manual-expense.service';
import { MixedTotalsInterceptor } from './mixed-totals.interceptor';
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
    ParsingModule,
    TaxModule,
    ReceiptsModule,
    WorkspaceCurrencyModule,
  ],
  controllers: [
    StatementUploadsController,
    StatementsController,
    StatementTeachController,
    StatementRowsController,
    StatementCopiesController,
    SmsTransactionsController,
  ],
  providers: [
    // For the whole API: statements are answered outside this module too.
    { provide: APP_INTERCEPTOR, useClass: MixedTotalsInterceptor },
    StatementsService,
    StatementRowsService,
    StatementFilesService,
    StatementTrashService,
    ManualExpenseService,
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
