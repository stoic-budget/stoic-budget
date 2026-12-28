import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  Category,
  Receipt,
  ReceiptProcessingJob,
  Statement,
  Tag,
  Transaction,
  User,
  WorkspaceMember,
} from '../../entities';
import { AuditModule } from '../audit/audit.module';
import { ClassificationModule } from '../classification/classification.module';
import { GeocodingModule } from '../geocoding/geocoding.module';
import { ParsingModule } from '../parsing/parsing.module';
import { TaxModule } from '../tax/tax.module';
import { TransactionsModule } from '../transactions/transactions.module';
import { WorkspaceCurrencyModule } from '../workspaces/workspace-currency.module';
import { ReceiptApprovalsController } from './receipt-approvals.controller';
import { ReceiptCurrencySubscriber } from './receipt-currency.subscriber';
import { ReceiptFilesController } from './receipt-files.controller';
import { ReceiptLocationController } from './receipt-location.controller';
import { ReceiptTagsController } from './receipt-tags.controller';
import { ReceiptTrashController } from './receipt-trash.controller';
import { ReceiptTrashScheduler } from './receipt-trash.scheduler';
import { ReceiptsController } from './receipts.controller';
import { ReceiptsService } from './receipts.service';
import { EmailReceiptParserService } from './services/email-receipt-parser.service';
import { ReceiptCategoryService } from './services/receipt-category.service';
import { ReceiptDocumentsService } from './services/receipt-documents.service';
import { ReceiptDuplicateService } from './services/receipt-duplicate.service';
import { ReceiptLocationService } from './services/receipt-location.service';
import { ReceiptMatchService } from './services/receipt-match.service';
import { ReceiptPlaceSuggestionService } from './services/receipt-place-suggestion.service';
import { ReceiptProcessorService } from './services/receipt-processor.service';
import { ReceiptPurgeService } from './services/receipt-purge.service';
import { ReceiptRestoreService } from './services/receipt-restore.service';
import { ReceiptSplitService } from './services/receipt-split.service';
import { ReceiptStageService } from './services/receipt-stage.service';
import { ReceiptTagsService } from './services/receipt-tags.service';
import { ReceiptTrashListService } from './services/receipt-trash-list.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Receipt,
      ReceiptProcessingJob,
      Category,
      Statement,
      Tag,
      Transaction,
      User,
      WorkspaceMember,
    ]),
    AuditModule,
    ParsingModule,
    ClassificationModule,
    GeocodingModule,
    WorkspaceCurrencyModule,
    TransactionsModule,
    TaxModule,
  ],
  controllers: [
    ReceiptTrashController,
    ReceiptsController,
    ReceiptApprovalsController,
    ReceiptTagsController,
    ReceiptLocationController,
    ReceiptFilesController,
  ],
  providers: [
    ReceiptsService,
    ReceiptCurrencySubscriber,
    EmailReceiptParserService,
    ReceiptCategoryService,
    ReceiptDocumentsService,
    ReceiptDuplicateService,
    ReceiptLocationService,
    ReceiptPlaceSuggestionService,
    ReceiptProcessorService,
    ReceiptStageService,
    ReceiptMatchService,
    ReceiptSplitService,
    ReceiptTagsService,
    ReceiptRestoreService,
    ReceiptPurgeService,
    ReceiptTrashListService,
    ReceiptTrashScheduler,
  ],
  exports: [
    ReceiptsService,
    ReceiptCategoryService,
    ReceiptDuplicateService,
    ReceiptMatchService,
    EmailReceiptParserService,
  ],
})
export class ReceiptsModule {}
