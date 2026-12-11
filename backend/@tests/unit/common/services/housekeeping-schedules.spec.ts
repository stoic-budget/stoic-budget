import { In } from 'typeorm';
import { IdempotencyService } from '../../../../src/common/services/idempotency.service';
import { InsightsService } from '../../../../src/modules/insights/insights.service';
import { WebhookDeliveryService } from '../../../../src/modules/webhooks/services/webhook-delivery.service';

/** What @nestjs/schedule reads to run a method on its own. */
const scheduled = (method: object) => Reflect.getMetadata('SCHEDULER_TYPE', method) !== undefined;

describe('housekeeping that has to run by itself', () => {
  it.each([
    ['expired idempotency keys', IdempotencyService.prototype.cleanupExpiredKeys],
    ['expired insights', InsightsService.prototype.cleanupExpired],
    ['old webhook deliveries', WebhookDeliveryService.prototype.pruneFinished],
  ])('is scheduled for %s', (_name, method) => {
    expect(scheduled(method as object)).toBe(true);
  });

  it('prunes only finished deliveries older than 90 days', async () => {
    const repo = { delete: vi.fn(async () => ({ affected: 2 })) };

    await new WebhookDeliveryService(repo as never).pruneFinished(new Date('2026-04-01T00:00:00Z'));

    const [where] = repo.delete.mock.calls[0] as unknown as [
      { status: unknown; createdAt: { value: Date } },
    ];
    expect(where.status).toEqual(In(['success', 'exhausted']));
    expect(where.createdAt.value.toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });
});
