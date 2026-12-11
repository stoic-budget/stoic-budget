import { Injectable, NotFoundException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { In, LessThan, Repository } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import { WebhookDelivery, WebhookDeliveryStatus } from '../../../entities/webhook-delivery.entity';
import { WebhookEvent } from '../../../entities/webhook-subscription.entity';

/** How long a finished delivery stays in its subscription's history. */
const KEEP_FINISHED_MS = 90 * 24 * 60 * 60 * 1000;

@Injectable()
export class WebhookDeliveryService {
  constructor(
    @InjectRepository(WebhookDelivery)
    private readonly repo: Repository<WebhookDelivery>,
  ) {}

  async enqueue(
    subscriptionId: string,
    event: WebhookEvent,
    payload: Record<string, unknown>,
  ): Promise<WebhookDelivery> {
    const delivery = this.repo.create({
      subscriptionId,
      event,
      payload,
      status: WebhookDeliveryStatus.PENDING,
      nextAttemptAt: new Date(),
    });
    return this.repo.save(delivery);
  }

  /** Deliveries still due for a retry are never touched. */
  @Cron(CronExpression.EVERY_DAY_AT_4AM)
  async pruneFinished(now = new Date()): Promise<void> {
    await this.repo.delete({
      status: In([WebhookDeliveryStatus.SUCCESS, WebhookDeliveryStatus.EXHAUSTED]),
      createdAt: LessThan(new Date(now.getTime() - KEEP_FINISHED_MS)),
    });
  }

  async findForSubscription(subscriptionId: string): Promise<WebhookDelivery[]> {
    return this.repo.find({
      where: { subscriptionId },
      order: { createdAt: 'DESC' },
      take: 100,
    });
  }

  async findOneScoped(id: string, workspaceId: string): Promise<WebhookDelivery> {
    const delivery = await this.repo
      .createQueryBuilder('d')
      .innerJoin('d.subscription', 'sub')
      .where('d.id = :id', { id })
      .andWhere('sub.workspaceId = :workspaceId', { workspaceId })
      .getOne();
    if (!delivery) throw new NotFoundException(appError('WEBHOOK_DELIVERY_NOT_FOUND'));
    return delivery;
  }

  async resetForRetry(id: string): Promise<void> {
    await this.repo.update(id, {
      status: WebhookDeliveryStatus.PENDING,
      // An exhausted delivery has used every attempt; without this the claim
      // query (attempt_count < max_attempts) never picks it up again.
      attemptCount: 0,
      lastError: null,
      nextAttemptAt: new Date(),
      lockedAt: null,
      lockedBy: null,
    });
  }
}
