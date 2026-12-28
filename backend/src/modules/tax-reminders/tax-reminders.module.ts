import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Workspace } from '../../entities/workspace.entity';
import { WorkspaceServiceSettings } from '../../entities/workspace-service-settings.entity';
import { ReferenceDataModule } from '../reference-data/reference-data.module';
import { TaxDeadlinesController } from './tax-deadlines.controller';
import { TaxDeadlinesService } from './tax-deadlines.service';

/**
 * Due dates of tax returns and the daily reminder sweep. The returns come from
 * a `TAX_DEADLINE_SOURCE`, which the open-source build does not provide.
 */
@Module({
  imports: [TypeOrmModule.forFeature([Workspace, WorkspaceServiceSettings]), ReferenceDataModule],
  controllers: [TaxDeadlinesController],
  providers: [TaxDeadlinesService],
  exports: [TaxDeadlinesService],
})
export class TaxRemindersModule {}
