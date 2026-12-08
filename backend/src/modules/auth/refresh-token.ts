import type { JwtService } from '@nestjs/jwt';
import type { StringValue } from 'ms';
import { DEV_DEFAULTS } from '../../common/utils/dev-defaults';
import { parseDurationMs, UNIT_MS } from './duration';
import type { JwtRefreshPayload } from './strategies/jwt-refresh.strategy';

const DEFAULT_REFRESH_TOKEN_EXPIRES_IN = '30d';
/** Without "remember me": a browser that restores its session cookies still lapses after a day idle. */
const SHORT_REFRESH_TOKEN_EXPIRES_IN = '1d';

export const jwtRefreshSecret = () =>
  process.env.JWT_REFRESH_SECRET ||
  (process.env.NODE_ENV !== 'production' ? DEV_DEFAULTS.JWT_REFRESH_SECRET : undefined);

/** The short lifetime never exceeds the one the operator configured. */
function refreshExpiresIn(shortLived: boolean | undefined): string {
  const configured = process.env.JWT_REFRESH_EXPIRES_IN || DEFAULT_REFRESH_TOKEN_EXPIRES_IN;
  return shortLived && parseDurationMs(configured, Number.POSITIVE_INFINITY) > UNIT_MS.d
    ? SHORT_REFRESH_TOKEN_EXPIRES_IN
    : configured;
}

export function signRefreshToken(jwtService: JwtService, payload: JwtRefreshPayload): string {
  const expiresIn = refreshExpiresIn(payload.shortLived);
  return jwtService.sign(payload, {
    secret: jwtRefreshSecret(),
    expiresIn: expiresIn as StringValue,
  });
}

/** Reads the claim of a token this server has just signed, so nothing is verified here. */
export function isShortLived(refreshToken: string): boolean {
  const body = refreshToken.split('.')[1];
  if (!body) {
    return false;
  }
  return JSON.parse(Buffer.from(body, 'base64url').toString()).shortLived === true;
}
