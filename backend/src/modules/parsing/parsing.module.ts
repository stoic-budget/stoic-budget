import { BullModule } from '@nestjs/bullmq';
import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ParsingLayoutTemplate } from '../../entities/parsing-layout-template.entity';
import { ParsingRule } from '../../entities/parsing-rule.entity';
import { Statement } from '../../entities/statement.entity';
import { Transaction } from '../../entities/transaction.entity';
import { User } from '../../entities/user.entity';
import { ClassificationModule } from '../classification/classification.module';
import { ImportModule } from '../import/import.module';
import { ObservabilityModule } from '../observability/observability.module';
import { TaxModule } from '../tax/tax.module';
import { TransactionsModule } from '../transactions/transactions.module';
import { ParserHealthController } from './controllers/parser-health.controller';
import { ParsingController } from './controllers/parsing.controller';
import {
  StaleStatementReaper,
  StatementParsingProcessor,
} from './queue/statement-parsing.processor';
import { STATEMENT_PARSING_QUEUE, StatementParsingQueue } from './queue/statement-parsing.queue';
import { DocumentClassifierService } from './services/document-classifier.service';
import { LayoutShareService } from './services/layout-share.service';
import { LayoutTemplateService } from './services/layout-template.service';
import { MetadataExtractionService } from './services/metadata-extraction.service';
import { OcrService } from './services/ocr.service';
import { ParserFactoryService } from './services/parser-factory.service';
import { ParserHealthService } from './services/parser-health.service';
import { RestoredImportService } from './services/restored-import.service';
import { StatementProcessingService } from './services/statement-processing.service';
import { StatementRowHintsService } from './services/statement-row-hints.service';
import { StatementSiblingsService } from './services/statement-siblings.service';
import { TransactionTypeDetectorService } from './services/transaction-type-detector.service';
import { UniversalAmountParser } from './services/universal-amount-parser.service';
import { UniversalExtractorService } from './services/universal-extractor.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Statement, Transaction, ParsingRule, ParsingLayoutTemplate, User]),
    ClassificationModule,
    forwardRef(() => ImportModule),
    ObservabilityModule,
    forwardRef(() => TransactionsModule),
    BullModule.registerQueue({ name: STATEMENT_PARSING_QUEUE }),
    TaxModule,
  ],
  controllers: [ParsingController, ParserHealthController],
  providers: [
    ParserFactoryService,
    ParserHealthService,
    LayoutTemplateService,
    LayoutShareService,
    StatementProcessingService,
    StatementSiblingsService,
    StatementRowHintsService,
    RestoredImportService,
    StatementParsingQueue,
    StatementParsingProcessor,
    StaleStatementReaper,
    UniversalAmountParser,
    MetadataExtractionService,
    DocumentClassifierService,
    OcrService,
    TransactionTypeDetectorService,
    UniversalExtractorService,
  ],
  exports: [
    ParserFactoryService,
    LayoutTemplateService,
    LayoutShareService,
    StatementProcessingService,
    StatementParsingQueue,
    UniversalAmountParser,
    MetadataExtractionService,
    DocumentClassifierService,
    OcrService,
    TransactionTypeDetectorService,
    UniversalExtractorService,
  ],
})
export class ParsingModule {}
