import { randomUUID } from 'node:crypto';
import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

const RELEASE_IF_OURS =
  "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";
const POLL_MS = 100;

/**
 * A lease in Redis, shared by every backend instance, for the custom-table
 * formula recalc and its rate job (#648). Unlike a database advisory lock it
 * holds no pool connection while the work runs: a lock kept in an open
 * transaction, while the work took a second connection, let a handful of
 * concurrent recalcs take the whole pool and wait for good.
 *
 * The lease expires after `ttlMs`, so an instance that dies holding it does
 * not block the others. Without Redis the work runs unleased: this
 * instance's own single-flight still holds, and an edit is never left
 * without its recalc.
 */
@Injectable()
export class RecalcLeaseService implements OnModuleDestroy {
  private readonly logger = new Logger(RecalcLeaseService.name);
  private connection: Redis | null = null;

  constructor(private readonly config: ConfigService) {}

  /**
   * `work` under the lease `key`. `wait`: until the holder releases it or it
   * expires; otherwise null at once when another instance holds it.
   */
  async run<T>(
    key: string,
    { wait, ttlMs }: { wait: boolean; ttlMs: number },
    work: () => Promise<T>,
  ): Promise<T | null> {
    const lease = `custom-tables:lease:${key}`;
    const token = randomUUID();
    let held: boolean;
    try {
      held = await this.claim(lease, token, ttlMs, wait);
    } catch (error) {
      this.logger.warn(`Recalc lease unavailable, running unleased: ${String(error)}`);
      return work();
    }
    if (!held) return null;
    try {
      return await work();
    } finally {
      await this.redis()
        .eval(RELEASE_IF_OURS, 1, lease, token)
        .catch(() => undefined);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.connection?.quit().catch(() => undefined);
  }

  private async claim(lease: string, token: string, ttlMs: number, wait: boolean) {
    for (;;) {
      if ((await this.redis().set(lease, token, 'PX', ttlMs, 'NX')) === 'OK') return true;
      if (!wait) return false;
      await new Promise(resolve => setTimeout(resolve, POLL_MS));
    }
  }

  private redis(): Redis {
    this.connection ??= new Redis(
      this.config.get<string>('REDIS_URL') || 'redis://localhost:6379',
      { maxRetriesPerRequest: 2, lazyConnect: false },
    );
    return this.connection;
  }
}
