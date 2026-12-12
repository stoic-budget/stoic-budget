import { Logger } from '@nestjs/common';
import { createCache } from 'cache-manager';
import { cacheOptions } from '@/config/cache.config';

describe('cacheOptions', () => {
  it('keeps entries for an hour by default, counted in milliseconds', () => {
    expect(cacheOptions('redis://127.0.0.1:1').ttl).toBe(60 * 60 * 1000);
  });

  it('stores in Redis', () => {
    const [store] = cacheOptions('redis://127.0.0.1:1').stores;

    expect(store.store.constructor.name).toBe('KeyvRedis');
  });

  it('answers a miss, and does not wait, while Redis is unreachable', async () => {
    const cache = createCache(cacheOptions('redis://127.0.0.1:1'));
    const started = Date.now();

    await cache.set('key', 'value');

    expect(await cache.get('key')).toBeUndefined();
    expect(Date.now() - started).toBeLessThan(3_000);
    await cache.disconnect().catch(() => undefined);
  });

  it('warns once, not on every reconnect attempt, while Redis is down', () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const [store] = cacheOptions('redis://127.0.0.1:1').stores;

    for (let attempt = 0; attempt < 50; attempt++) store.emit('error', new Error('connect refused'));

    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
