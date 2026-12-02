import { EventEmitter } from 'node:events';
import { Logger } from '@nestjs/common';
import {
  LEASE_WAIT_MS,
  RecalcLeaseService,
} from '../../../src/modules/custom-tables/recalc-lease.service';

/** ioredis as an event emitter that never connects: enough to see its listeners. */
vi.mock('ioredis', () => ({ default: class FakeRedis extends EventEmitter {} }));

/** A lease over a fake Redis: `answers` are what SET NX replies, in turn. */
function build(answers: Array<'OK' | null | Error>) {
  const redis = {
    set: vi.fn(async () => {
      const answer = answers.length > 1 ? answers.shift() : answers[0];
      if (answer instanceof Error) throw answer;
      return answer;
    }),
    eval: vi.fn(async () => 1),
  };
  const service = new RecalcLeaseService({ get: () => undefined } as never);
  (service as unknown as { connection: unknown }).connection = redis;
  return { service, redis };
}

describe('RecalcLeaseService (#648)', () => {
  it('runs the work under the lease and releases only its own', async () => {
    const { service, redis } = build(['OK']);
    const work = vi.fn(async () => 'done');

    await expect(service.run('recalc:t', { wait: true, ttlMs: 1000 }, work)).resolves.toBe('done');

    const [key, token, , ttl, nx] = redis.set.mock.calls[0] as unknown as unknown[];
    expect([key, ttl, nx]).toEqual(['custom-tables:lease:recalc:t', 1000, 'NX']);
    expect(redis.eval).toHaveBeenCalledWith(expect.stringContaining("redis.call('del'"), 1, key, token);
  });

  it('skips at once when another instance holds it and the caller does not wait', async () => {
    const { service } = build([null]);
    const work = vi.fn(async () => 'done');

    await expect(service.run('rate-recalc', { wait: false, ttlMs: 1000 }, work)).resolves.toBeNull();
    expect(work).not.toHaveBeenCalled();
  });

  it('waits for the holder when asked, then runs', async () => {
    const { service, redis } = build([null, null, 'OK']);

    await expect(service.run('recalc:t', { wait: true, ttlMs: 1000 }, async () => 'done')).resolves.toBe('done');
    expect(redis.set).toHaveBeenCalledTimes(3);
  });

  it('runs unleased when Redis is down, so an edit still gets its recalc', async () => {
    const { service } = build([new Error('connection refused')]);

    await expect(service.run('recalc:t', { wait: true, ttlMs: 1000 }, async () => 'done')).resolves.toBe('done');
  });

  it('stops waiting at the deadline, with growing pauses between tries, and runs anyway', async () => {
    vi.useFakeTimers();
    try {
      const { service, redis } = build([null]);
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const work = vi.fn(async () => 'done');

      const pending = service.run('recalc:t', { wait: true, ttlMs: 1000 }, work);
      await vi.advanceTimersByTimeAsync(LEASE_WAIT_MS + 5_000);

      await expect(pending).resolves.toBe('done');
      // 50, 100, 200 … ms up to 2 s: far fewer tries than a fixed 100 ms poll.
      expect(redis.set.mock.calls.length).toBeGreaterThan(5);
      expect(redis.set.mock.calls.length).toBeLessThan(LEASE_WAIT_MS / 1000);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('running anyway'));
      warn.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  it('listens for Redis errors and says so once, not once per reconnect', () => {
    const service = new RecalcLeaseService({ get: () => undefined } as never);
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const client = (service as unknown as { redis(): EventEmitter }).redis();

    expect(client.listenerCount('error')).toBe(1);
    client.emit('error', new Error('ECONNREFUSED'));
    client.emit('error', new Error('ECONNREFUSED'));
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
