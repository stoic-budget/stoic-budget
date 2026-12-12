import { createKeyv } from '@keyv/redis';
import { Logger } from '@nestjs/common';

const DEFAULT_TTL_MS = 60 * 60 * 1000;
const CONNECT_TIMEOUT_MS = 500;
// The client reconnects in a loop while Redis is down; say so once a minute, not on every attempt.
const WARN_EVERY_MS = 60_000;

const logger = new Logger('Cache');

/**
 * The app-wide cache, shared by every instance through Redis. Lifetimes are in
 * milliseconds. While Redis is unreachable a read is a miss and a write is
 * dropped: nothing here is the only copy of what it holds, and no request waits.
 */
export function cacheOptions(url: string) {
  const store = createKeyv(
    { url, disableOfflineQueue: true },
    { namespace: 'cache', throwOnConnectError: false, connectionTimeout: CONNECT_TIMEOUT_MS },
  );
  let lastWarnedAt = 0;
  store.on('error', (error: Error) => {
    const now = Date.now();
    if (now - lastWarnedAt < WARN_EVERY_MS) return;
    lastWarnedAt = now;
    logger.warn(`Cache unavailable: ${error.message}`);
  });
  return { stores: [store], ttl: DEFAULT_TTL_MS };
}
