import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Statement, Transaction, User, WorkspaceMember } from '../../entities';
import { Category } from '../../entities/category.entity';
import { AuditModule } from '../audit/audit.module';
import { ExchangeRatesModule } from '../exchange-rates/exchange-rates.module';
import { WorkspaceCurrencyModule } from '../workspaces/workspace-currency.module';
import { CategoriesController } from './categories.controller';
import { CategoriesService } from './categories.service';
import { CategoryMergeService } from './category-merge.service';
import { CategorySummaryService } from './category-summary.service';
import { WhatChangedService } from './what-changed.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Category, User, WorkspaceMember, Transaction, Statement]),
    AuditModule,
    ExchangeRatesModule,
    WorkspaceCurrencyModule,
  ],
  controllers: [CategoriesController],
  providers: [CategoriesService, CategorySummaryService, CategoryMergeService, WhatChangedService],
  exports: [CategoriesService, WhatChangedService],
})
export class CategoriesModule {}
