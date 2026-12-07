import { isShortLived, signRefreshToken } from '@/modules/auth/refresh-token';
import { JwtService } from '@nestjs/jwt';

describe('refresh token lifetime', () => {
  const originalEnv = { ...process.env };
  const jwt = new JwtService({});
  const payload = { sub: '1', type: 'refresh' as const, sessionId: 'session-1' };

  const lifetimeSeconds = (shortLived?: boolean) => {
    const token = signRefreshToken(jwt, { ...payload, shortLived });
    const { exp, iat } = jwt.decode(token);
    expect(isShortLived(token)).toBe(shortLived === true);
    return exp - iat;
  };

  beforeEach(() => {
    process.env.JWT_REFRESH_SECRET = 'test-refresh-secret';
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it.each([
    ['30d', 30 * 86400, 86400],
    ['2w', 14 * 86400, 86400],
    ['1h', 3600, 3600],
  ])('with %s configured', (configured, long, short) => {
    process.env.JWT_REFRESH_EXPIRES_IN = configured;

    expect(lifetimeSeconds()).toBe(long);
    expect(lifetimeSeconds(true)).toBe(short);
  });
});
