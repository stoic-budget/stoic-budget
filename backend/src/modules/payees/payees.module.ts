import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Category } from '../../entities/category.entity';
import { Payee } from '../../entities/payee.entity';
import { PayeeAlias } from '../../entities/payee-alias.entity';
import { Transaction } from '../../entities/transaction.entity';
import { User } from '../../entities/user.entity';
import { WorkspaceMember } from '../../entities/workspace-member.entity';
import { AuditModule } from '../audit/audit.module';
import { ClassificationModule } from '../classification/classification.module';
import { ExchangeRatesModule } from '../exchange-rates/exchange-rates.module';
import { PayPeriodModule } from '../pay-period/pay-period.module';
import { ReferenceDataModule } from '../reference-data/reference-data.module';
import { TaxModule } from '../tax/tax.module';
import { WorkspaceCurrencyModule } from '../workspaces/workspace-currency.module';
import { PayeeEditsService } from './payee-edits.service';
import { PayeeFlowRuleController } from './payee-flow-rule.controller';
import { PayeeFlowRuleService } from './payee-flow-rule.service';
import { PayeeLogosController } from './payee-logos.controller';
import { PayeeLogosService } from './payee-logos.service';
import { PayeePeersService } from './payee-peers.service';
import { PayeesController } from './payees.controller';
import { PayeesService } from './payees.service';
import { PayeesOverviewService } from './payees-overview.service';
import { TransactionPayeeSubscriber } from './transaction-payee.subscriber';

@Module({
  imports: [
    TypeOrmModule.forFeature([Payee, PayeeAlias, Category, Transaction, User, WorkspaceMember]),
    AuditModule,
    ClassificationModule,
    TaxModule,
    ReferenceDataModule,
    ExchangeRatesModule,
    WorkspaceCurrencyModule,
    PayPeriodModule,
  ],
  controllers: [PayeesController, PayeeLogosController, PayeeFlowRuleController],
  providers: [
    PayeesService,
    PayeeEditsService,
    PayeeFlowRuleService,
    PayeeLogosService,
    PayeesOverviewService,
    PayeePeersService,
    TransactionPayeeSubscriber,
  ],
  exports: [PayeesService],
})
export class PayeesModule {}
