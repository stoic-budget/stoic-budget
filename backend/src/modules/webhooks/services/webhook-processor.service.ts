import { createHmac, randomUUID } from 'node:crypto';
import * as http from 'node:http';
import * as https from 'node:https';
import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  assertPublicEgressUrl,
  createPublicEgressHttpAgents,
} from '../../../common/utils/egress-url.util';
import { WebhookDelivery, WebhookDeliveryStatus } from '../../../entities/webhook-delivery.entity';
import { WebhookSubscription } from '../../../entities/webhook-subscription.entity';
import { WorkspacePluginsService } from '../../workspaces/workspace-plugins.service';

// HOSTNAME is set by Docker and Kubernetes alike; the UUID covers a bare
// process run outside a container.
const LOCK_ID = `processor-${process.env.HOSTNAME ?? randomUUID()}`;
const HTTP_TIMEOUT_MS = Number.parseInt(process.env.WEBHOOK_HTTP_TIMEOUT_MS ?? '10000', 10);
const RESPONSE_BODY_LIMIT = 4096;
// A tick takes up to BATCH_SIZE deliveries and sends CONCURRENCY of them at a time;
// one per tick left a 500-row import hours behind.
const BATCH_SIZE = Number.parseInt(process.env.WEBHOOK_BATCH_SIZE ?? '20', 10);
const CONCURRENCY = Number.parseInt(process.env.WEBHOOK_CONCURRENCY ?? '5', 10);

@Injectable()
export class WebhookProcessorService {
  private readonly logger = new Logger(WebhookProcessorService.name);
  private running = false;

  constructor(
    @InjectRepository(WebhookDelivery)
    private readonly deliveryRepo: Repository<WebhookDelivery>,
    @InjectRepository(WebhookSubscription)
    private readonly subRepo: Repository<WebhookSubscription>,
    private readonly plugins: WorkspacePluginsService,
  ) {}

  @Interval(5000)
  async tick(): Promise<void> {
    if (this.running) {
      return;
    }
    this.running = true;
    try {
      const deliveries = await this.claimBatch();
      await runPool(deliveries, CONCURRENCY, async delivery => {
        try {
          await this.processDelivery(delivery);
        } catch (err) {
          // Left in `processing`; the stale-lock rule hands it back after 15 minutes.
          this.logger.warn(
            `Delivery ${delivery.id} failed to process: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      });
    } catch (err) {
      this.logger.warn(
        `Webhook processor tick failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      this.running = false;
    }
  }

  /**
   * POST через агентов с pinned DNS-lookup: проверка assertPublicEgressUrl и
   * само соединение резолвят имя одинаково, иначе низкий TTL позволял бы
   * DNS-rebinding на внутренние адреса между проверкой и запросом.
   * Глобальный fetch (undici) не принимает эти агенты, поэтому node:http(s).
   */
  private postWithPinnedDns(
    url: string,
    body: string,
    headers: Record<string, string>,
    deadlineMs = HTTP_TIMEOUT_MS,
  ): Promise<{ status: number; body: string }> {
    const { httpAgent, httpsAgent } = createPublicEgressHttpAgents();
    const parsed = new URL(url);
    const isHttps = parsed.protocol === 'https:';
    const transport = isHttps ? https : http;
    const agent = isHttps ? httpsAgent : httpAgent;

    return new Promise((resolve, reject) => {
      // `timeout` below is the socket's idle time: a receiver that trickles its
      // answer never trips it. This one bounds the whole exchange.
      const deadline = setTimeout(
        () => req.destroy(new Error(`Webhook request timed out after ${deadlineMs}ms`)),
        deadlineMs,
      );
      const settle =
        <T>(finish: (value: T) => void) =>
        (value: T) => {
          clearTimeout(deadline);
          finish(value);
        };
      const req = transport.request(
        parsed,
        { method: 'POST', headers, agent, timeout: HTTP_TIMEOUT_MS },
        res => {
          const chunks: Buffer[] = [];
          let received = 0;
          const answer = settle(() =>
            resolve({
              status: res.statusCode ?? 0,
              body: Buffer.concat(chunks).subarray(0, RESPONSE_BODY_LIMIT).toString('utf8'),
            }),
          );
          // Редиректам не следуем (как и раньше): цель редиректа не проходила бы egress-проверку.
          res.on('data', (chunk: Buffer) => {
            chunks.push(chunk);
            received += chunk.length;
            // Only this much is kept, so there is nothing more to wait for.
            if (received >= RESPONSE_BODY_LIMIT) {
              answer(undefined);
              res.destroy();
            }
          });
          res.on('end', answer);
          res.on('error', settle(reject));
        },
      );
      req.on('timeout', () =>
        req.destroy(new Error(`Webhook request timed out after ${HTTP_TIMEOUT_MS}ms`)),
      );
      req.on('error', settle(reject));
      req.end(body);
    });
  }

  /**
   * Locks up to BATCH_SIZE due deliveries and loads them as entities. The raw
   * UPDATE returns snake_case columns, so only ids come back from it: reading
   * `subscriptionId` off a raw row gave undefined, and `findOne` with an
   * undefined id returns an arbitrary subscription — another workspace's.
   */
  private async claimBatch(): Promise<WebhookDelivery[]> {
    // A stale lock is a send whose outcome was never saved: taking it again counts
    // as an attempt here, so a save that always fails cannot send for good.
    const result = await this.deliveryRepo.query(
      `
      WITH given_up AS (
        UPDATE webhook_deliveries
        SET status = 'exhausted', attempt_count = max_attempts, locked_at = NULL, locked_by = NULL
        WHERE status = 'processing'
          AND locked_at < now() - interval '15 minutes'
          AND attempt_count + 1 >= max_attempts
      )
      UPDATE webhook_deliveries
      SET attempt_count = attempt_count + CASE WHEN status = 'processing' THEN 1 ELSE 0 END,
        status = 'processing', locked_at = now(), locked_by = $1
      WHERE id IN (
        SELECT id FROM webhook_deliveries
        WHERE (
          status IN ('pending', 'failed')
          AND attempt_count < max_attempts
          AND (next_attempt_at IS NULL OR next_attempt_at <= now())
        )
        OR (
          status = 'processing'
          AND locked_at < now() - interval '15 minutes'
          AND attempt_count + 1 < max_attempts
        )
        ORDER BY created_at ASC
        LIMIT $2
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id
    `,
      [LOCK_ID, BATCH_SIZE],
    );
    const ids = ((result[0] ?? []) as Array<{ id: string }>).map(row => row.id);
    if (ids.length === 0) {
      return [];
    }
    return this.deliveryRepo.find({ where: { id: In(ids) }, order: { createdAt: 'ASC' } });
  }

  private async processDelivery(delivery: WebhookDelivery): Promise<void> {
    const sub = await this.subRepo.findOne({ where: { id: delivery.subscriptionId } });
    if (!sub?.isActive) {
      await this.deliveryRepo.save({
        ...delivery,
        status: WebhookDeliveryStatus.EXHAUSTED,
        lastError: sub ? 'Subscription is inactive' : 'Subscription not found',
      });
      return;
    }
    // Queued before the plugin was switched off. Kept retryable from the UI.
    if (!(await this.plugins.isEnabled(sub.workspaceId, 'webhooks'))) {
      await this.deliveryRepo.save({
        ...delivery,
        status: WebhookDeliveryStatus.EXHAUSTED,
        lastError: 'Webhooks are turned off for this workspace',
        lockedAt: null,
        lockedBy: null,
      });
      return;
    }

    const payloadStr = JSON.stringify(delivery.payload);
    const signature = this.buildSignature(sub.secret, payloadStr);

    let responseCode: number | null = null;
    let responseBody: string | null = null;
    let error: string | null = null;
    let success = false;

    try {
      await assertPublicEgressUrl(sub.url);
      const res = await this.postWithPinnedDns(sub.url, payloadStr, {
        'Content-Type': 'application/json',
        'X-Stoic-Budget-Signature': signature,
        'X-Stoic-Budget-Event': delivery.event,
        'X-Stoic-Budget-Delivery': delivery.id,
        // The names receivers were built against before the rename; kept so they keep verifying.
        'X-Seneca-Signature': signature,
        'X-Seneca-Event': delivery.event,
        'X-Seneca-Delivery': delivery.id,
      });
      responseCode = res.status;
      // Postgres refuses a NUL byte in a text column, and a save that throws leaves
      // the delivery `processing`: it would be sent again every 15 minutes for good.
      responseBody = res.body.slice(0, RESPONSE_BODY_LIMIT).replaceAll('\u0000', '');
      success = res.status >= 200 && res.status < 300;
    } catch (err: unknown) {
      error = (err instanceof Error ? err.message : String(err)).replaceAll('\u0000', '');
    }

    const attemptCount = delivery.attemptCount + 1;
    const maxAttempts = delivery.maxAttempts;
    let status: WebhookDeliveryStatus;
    let nextAttemptAt: Date | null = null;

    if (success) {
      status = WebhookDeliveryStatus.SUCCESS;
    } else if (attemptCount >= maxAttempts) {
      status = WebhookDeliveryStatus.EXHAUSTED;
    } else {
      status = WebhookDeliveryStatus.FAILED;
      nextAttemptAt = new Date(Date.now() + this.backoffMs(attemptCount));
    }

    await this.deliveryRepo.save({
      ...delivery,
      status,
      attemptCount,
      nextAttemptAt,
      lastAttemptedAt: new Date(),
      lastResponseCode: responseCode,
      lastResponseBody: responseBody,
      lastError: error,
      lockedAt: null,
      lockedBy: null,
    });

    if (!success) {
      this.logger.warn(
        `Delivery ${delivery.id} attempt ${attemptCount} failed: ${error ?? `HTTP ${responseCode}`}`,
      );
    }
  }

  private buildSignature(secret: string, payload: string): string {
    return `sha256=${createHmac('sha256', secret).update(payload).digest('hex')}`;
  }

  private backoffMs(attemptCount: number): number {
    return 30_000 * 10 ** (attemptCount - 1);
  }
}

/** Runs `worker` over `items`, at most `limit` at a time. */
async function runPool<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const lanes = Array.from({ length: Math.min(Math.max(limit, 1), items.length) }, async () => {
    while (next < items.length) {
      const item = items[next];
      next += 1;
      await worker(item);
    }
  });
  await Promise.all(lanes);
}
