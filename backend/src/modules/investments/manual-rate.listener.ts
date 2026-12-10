import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { InvestmentHolding } from '../../entities/investment-holding.entity';
import {
  MANUAL_RATE_SET,
  type ManualRateSetEvent,
} from '../exchange-rates/manual-rate.event';
import { movedAccounts } from './holding-queries';
import { InvestmentsService } from './investments.service';

/**
 * An account whose holding had no rate kept its last balance, which leaves that holding out. The
 * rate that was just entered writes the balance again, not tomorrow's price job.
 */
@Injectable()
export class ManualRateListener {
  constructor(
    private readonly investmentsService: InvestmentsService,
    @InjectRepository(InvestmentHolding)
    private readonly holdingRepository: Repository<InvestmentHolding>,
  ) {}

  @OnEvent(MANUAL_RATE_SET)
  async revalue({ workspaceId }: ManualRateSetEvent): Promise<void> {
    const holdings = await this.holdingRepository.find({ where: { workspaceId } });
    const currency = await this.investmentsService.workspaceCurrency(workspaceId);
    for (const accountId of movedAccounts(holdings, new Set(), currency)) {
      await this.investmentsService.writeSnapshot(null, workspaceId, accountId);
    }
  }
}
