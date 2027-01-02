import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BalanceAccount } from '../../entities/balance-account.entity';
import { BalanceSnapshot } from '../../entities/balance-snapshot.entity';
import { CryptoPrice } from '../../entities/crypto-price.entity';
import { CryptoWallet } from '../../entities/crypto-wallet.entity';
import { Transaction } from '../../entities/transaction.entity';
import { Workspace } from '../../entities/workspace.entity';
import { WorkspaceCoin } from '../../entities/workspace-coin.entity';
import { WorkspaceMember } from '../../entities/workspace-member.entity';
import { AuditModule } from '../audit/audit.module';
import { BalanceModule } from '../balance/balance.module';
import { ClassificationModule } from '../classification/classification.module';
import { RecalcLeaseService } from '../custom-tables/recalc-lease.service';
import { ExchangeRatesModule } from '../exchange-rates/exchange-rates.module';
import { TaxModule } from '../tax/tax.module';
import { TransactionsModule } from '../transactions/transactions.module';
import { BitcoinClient } from './bitcoin.client';
import { CryptoController } from './crypto.controller';
import { CryptoService } from './crypto.service';
import { CryptoAddressNamesService } from './crypto-address-names.service';
import { CryptoAwaitingRateListener } from './crypto-awaiting-rate.listener';
import { CryptoBalanceService } from './crypto-balance.service';
import { CryptoCoinChoiceService } from './crypto-coin-choice.service';
import { CryptoCoinDetailService } from './crypto-coin-detail.service';
import { CryptoCoinsController } from './crypto-coins.controller';
import { CryptoCoinsService } from './crypto-coins.service';
import { CryptoFirstSyncProcessor } from './crypto-first-sync.processor';
import { CRYPTO_FIRST_SYNC_QUEUE, CryptoFirstSyncQueue } from './crypto-first-sync.queue';
import { CryptoHoldingsService } from './crypto-holdings.service';
import { CryptoIconsService } from './crypto-icons.service';
import { CryptoImportService } from './crypto-import.service';
import { CryptoNamedTransfersListener } from './crypto-named-transfers.listener';
import { CryptoOwnMovesSubscriber } from './crypto-own-moves.subscriber';
import { CryptoPriceService } from './crypto-price.service';
import { CryptoSnapshotScheduler } from './crypto-snapshot.scheduler';
import { CryptoSyncService } from './crypto-sync.service';
import { SolanaRpcClient } from './solana-rpc.client';
import { TronGridClient } from './tron-grid.client';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      CryptoWallet,
      Transaction,
      Workspace,
      WorkspaceMember,
      WorkspaceCoin,
      CryptoPrice,
      BalanceAccount,
      BalanceSnapshot,
    ]),
    BullModule.registerQueue({ name: CRYPTO_FIRST_SYNC_QUEUE }),
    AuditModule,
    ClassificationModule,
    TaxModule,
    BalanceModule,
    ExchangeRatesModule,
    TransactionsModule,
  ],
  controllers: [CryptoController, CryptoCoinsController],
  providers: [
    CryptoService,
    CryptoAddressNamesService,
    CryptoNamedTransfersListener,
    CryptoSyncService,
    CryptoAwaitingRateListener,
    CryptoFirstSyncQueue,
    RecalcLeaseService,
    CryptoFirstSyncProcessor,
    CryptoPriceService,
    CryptoCoinsService,
    CryptoCoinChoiceService,
    CryptoCoinDetailService,
    CryptoHoldingsService,
    CryptoBalanceService,
    CryptoOwnMovesSubscriber,
    CryptoSnapshotScheduler,
    CryptoImportService,
    CryptoIconsService,
    TronGridClient,
    BitcoinClient,
    SolanaRpcClient,
  ],
  exports: [CryptoService, CryptoPriceService, CryptoHoldingsService],
})
export class CryptoModule {}
