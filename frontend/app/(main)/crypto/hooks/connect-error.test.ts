import { describe, expect, it } from 'vitest';
import { connectRefusalMessage, resolveConnectError } from './connect-error';

const failure = (status: number, code: string) => ({
  isAxiosError: true,
  response: { status, data: { error: { code } } },
});

describe('connect errors', () => {
  it('keeps a duplicate address apart from a refusal on the merits', () => {
    expect(resolveConnectError(failure(409, 'CRYPTO_ADDRESS_ALREADY_CONNECTED'))).toBe('duplicate');
    expect(resolveConnectError(failure(409, 'CRYPTO_ADDRESS_OVERLAPS_WALLET'))).toBe('refused');
    expect(resolveConnectError(failure(400, 'CRYPTO_EXTENDED_KEY_LIMIT'))).toBe('refused');
    expect(resolveConnectError(failure(500, 'INTERNAL'))).toBe('failed');
    expect(connectRefusalMessage(failure(409, 'CRYPTO_ADDRESS_ALREADY_CONNECTED'))).toBeNull();
  });
});
