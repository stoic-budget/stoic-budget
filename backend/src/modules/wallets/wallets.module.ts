import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Statement } from '../../entities/statement.entity';
import { Transaction } from '../../entities/transaction.entity';
import { Wallet } from '../../entities/wallet.entity';
import { WorkspaceMember } from '../../entities/workspace-member.entity';
import { AuditModule } from '../audit/audit.module';
import { ExchangeRatesModule } from '../exchange-rates/exchange-rates.module';
import { LoansModule } from '../loans/loans.module';
import { WorkspaceCurrencyModule } from '../workspaces/workspace-currency.module';
import { MoneyFitSubscriber } from './money-fit.subscriber';
import { PrivateAccountRowsSubscriber } from './private-account-rows.subscriber';
import { StatementCoverageService } from './statement-coverage.service';
import { WalletBalanceCheckController } from './wallet-balance-check.controller';
import { WalletBalanceCheckService } from './wallet-balance-check.service';
import { WalletCoverageService } from './wallet-coverage.service';
import { WalletStatementsService } from './wallet-statements.service';
import { WalletsController } from './wallets.controller';
import { WalletsService } from './wallets.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Wallet, WorkspaceMember, Transaction, Statement]),
    WorkspaceCurrencyModule,
    ExchangeRatesModule,
    AuditModule,
    // Loan terms and schedules live on debt wallets; registered here so the app module stays small.
    LoansModule,
  ],
  controllers: [WalletsController, WalletBalanceCheckController],
  providers: [
    WalletsService,
    WalletStatementsService,
    WalletCoverageService,
    StatementCoverageService,
    WalletBalanceCheckService,
    MoneyFitSubscriber,
    PrivateAccountRowsSubscriber,
  ],
  exports: [WalletsService],
})
export class WalletsModule {}
