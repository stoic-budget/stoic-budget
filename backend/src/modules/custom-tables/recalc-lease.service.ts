import { randomUUID } from 'node:crypto';
import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

const RELEASE_IF_OURS =
  "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";
const FIRST_POLL_MS = 50;
const MAX_POLL_MS = 2_000;
/** How long a waiting recalc waits for a holder before it runs anyway. */
export const LEASE_WAIT_MS = 60_000;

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
    let held: boolean | 'deadline';
    try {
      held = await this.claim(lease, token, ttlMs, wait);
    } catch (error) {
      this.logger.warn(`Recalc lease unavailable, running unleased: ${String(error)}`);
      return work();
    }
    if (held === 'deadline') {
      this.logger.warn(`Recalc lease ${key} still held after ${LEASE_WAIT_MS} ms, running anyway`);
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

  /**
   * True when claimed; false when held elsewhere and not waiting; 'deadline'
   * when still held after `LEASE_WAIT_MS` of waiting, the delay between tries
   * doubling up to `MAX_POLL_MS`.
   */
  private async claim(
    lease: string,
    token: string,
    ttlMs: number,
    wait: boolean,
  ): Promise<boolean | 'deadline'> {
    const deadline = Date.now() + LEASE_WAIT_MS;
    for (let delay = FIRST_POLL_MS; ; delay = Math.min(delay * 2, MAX_POLL_MS)) {
      if ((await this.redis().set(lease, token, 'PX', ttlMs, 'NX')) === 'OK') return true;
      if (!wait) return false;
      if (Date.now() >= deadline) return 'deadline';
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }

  private redis(): Redis {
    if (!this.connection) {
      this.connection = new Redis(
        this.config.get<string>('REDIS_URL') || 'redis://localhost:6379',
        { maxRetriesPerRequest: 2, lazyConnect: false },
      );
      // ioredis emits every failed reconnect: said once, not as "Unhandled error event".
      let told = false;
      this.connection.on('error', error => {
        if (told) return;
        told = true;
        this.logger.warn(`Recalc lease Redis unavailable: ${String(error)}`);
      });
      this.connection.on('ready', () => {
        told = false;
      });
    }
    return this.connection;
  }
}
