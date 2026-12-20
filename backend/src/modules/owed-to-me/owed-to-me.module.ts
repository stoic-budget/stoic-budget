import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OwedAmount } from '../../entities/owed-amount.entity';
import { Transaction } from '../../entities/transaction.entity';
import { OwedToMeController } from './owed-to-me.controller';
import { OwedToMeService } from './owed-to-me.service';

@Module({
  imports: [TypeOrmModule.forFeature([OwedAmount, Transaction])],
  controllers: [OwedToMeController],
  providers: [OwedToMeService],
})
export class OwedToMeModule {}
