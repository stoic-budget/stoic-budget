import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, type Repository } from 'typeorm';
import { User } from '../../../entities/user.entity';
import { finishAddressRedaction } from './forget-deleted-account';

/**
 * Finishes the audit redaction of deleted accounts whose own run failed or was cut
 * off by a crash or restart (#1877). Running it beside a deletion is harmless.
 */
@Injectable()
export class AddressRedactionSweep {
  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
  ) {}

  @Cron(CronExpression.EVERY_10_MINUTES)
  async run(): Promise<void> {
    const pending = await this.users.find({
      where: { pendingRedactionAddress: Not(IsNull()) },
      select: { id: true, email: true, pendingRedactionAddress: true },
      withDeleted: true,
    });
    for (const user of pending) {
      await finishAddressRedaction(this.users.manager, {
        userId: user.id,
        address: user.pendingRedactionAddress,
        placeholder: user.email,
      });
    }
  }
}
