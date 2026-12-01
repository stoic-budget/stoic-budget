import { RecalcLeaseService } from '../../../src/modules/custom-tables/recalc-lease.service';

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
});
