import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { Workspace } from '../../entities';
import { MANUAL_RATE_SET, type ManualRateSetEvent } from '../exchange-rates/manual-rate.event';
import { LedgerSyncQueue } from './queue/ledger-sync.queue';

/** Openings and rows that failed for want of a rate are booked now, not after the retry pause. */
@Injectable()
export class LedgerManualRateListener {
  constructor(
    @InjectRepository(Workspace)
    private readonly workspaceRepository: Repository<Workspace>,
    private readonly queue: LedgerSyncQueue,
  ) {}

  @OnEvent(MANUAL_RATE_SET)
  async retry({ workspaceId }: ManualRateSetEvent): Promise<void> {
    await this.workspaceRepository.query(
      // Long ago rather than NULL: reports keep saying an opening is missing until it is booked.
      `UPDATE "workspaces" SET "ledger_openings_attempted_at" = 'epoch'
        WHERE "id" = $1 AND "ledger_openings_dirty"`,
      [workspaceId],
    );
    await this.workspaceRepository.query(
      `UPDATE "transactions" SET "ledger_attempted_at" = NULL
        WHERE "workspace_id" = $1 AND "ledger_dirty" AND "ledger_error" LIKE 'FX_RATE_MISSING:%'`,
      [workspaceId],
    );
    await this.queue.enqueue(workspaceId);
  }
}
