import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OwedAmount } from '../../entities/owed-amount.entity';
import { Transaction } from '../../entities/transaction.entity';
import { ExchangeRatesModule } from '../exchange-rates/exchange-rates.module';
import { OwedToMeController } from './owed-to-me.controller';
import { OwedToMeService } from './owed-to-me.service';

@Module({
  imports: [TypeOrmModule.forFeature([OwedAmount, Transaction]), ExchangeRatesModule],
  controllers: [OwedToMeController],
  providers: [OwedToMeService],
  exports: [OwedToMeService],
})
export class OwedToMeModule {}
