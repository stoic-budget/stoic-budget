import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { InjectRepository } from '@nestjs/typeorm';
import type { Request } from 'express';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { IsNull, type Repository } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import { devDefault } from '../../../common/utils/dev-defaults';
import { AuthSession } from '../../../entities/auth-session.entity';
import { User } from '../../../entities/user.entity';
import { ACCESS_TOKEN_COOKIE } from '../auth-cookies';

export interface JwtPayload {
  sub: string;
  email: string;
  role: string;
  tokenVersion?: number;
  sessionId?: string;
  iat?: number;
  exp?: number;
  jti?: string;
}

export interface AuthenticatedUser extends User {
  currentSessionId?: string | null;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    @InjectRepository(User)
    private userRepository: Repository<User>,
    @InjectRepository(AuthSession)
    private authSessionRepository: Repository<AuthSession>,
  ) {
    // The secret access tokens are signed with (auth.module).
    const jwtSecret = devDefault(configService.get<string>('JWT_SECRET'), 'JWT_SECRET');

    super({
      // Cookie first, Authorization header second. Browsers get the httpOnly
      // cookie (unreadable by injected script); programmatic clients that
      // already send a bearer token keep working unchanged.
      jwtFromRequest: ExtractJwt.fromExtractors([
        (req: Request) => req?.cookies?.[ACCESS_TOKEN_COOKIE] ?? null,
        ExtractJwt.fromAuthHeaderAsBearerToken(),
      ]),
      ignoreExpiration: false,
      secretOrKey: jwtSecret,
    });
  }

  async validate(payload: JwtPayload): Promise<AuthenticatedUser> {
    if (!(payload?.sub && payload.email)) {
      throw new UnauthorizedException(appError('AUTH_TOKEN_PAYLOAD_INVALID'));
    }

    const user = await this.userRepository.findOne({
      where: { id: payload.sub },
    });

    if (!user) {
      throw new UnauthorizedException(appError('AUTH_USER_NOT_FOUND_OR_INACTIVE'));
    }

    if (user.isActive === false) {
      throw new UnauthorizedException(appError('AUTH_USER_INACTIVE'));
    }

    const tokenVersion = payload.tokenVersion ?? 0;
    if ((user.tokenVersion ?? 0) !== tokenVersion) {
      throw new UnauthorizedException(appError('AUTH_TOKEN_REVOKED'));
    }

    // Revoking a single session only marks the row; without this check the
    // access token of that device would keep working until it expires.
    // Legacy tokens carry no sessionId — they stay covered by tokenVersion alone.
    if (payload.sessionId) {
      const session = await this.authSessionRepository.findOne({
        where: { id: payload.sessionId, userId: user.id, revokedAt: IsNull() },
        select: {
          id: true,
        },
      });

      if (!session) {
        throw new UnauthorizedException(appError('AUTH_SESSION_NOT_ACTIVE'));
      }
    }

    return {
      ...user,
      currentSessionId: payload.sessionId || null,
    } as AuthenticatedUser;
  }
}
