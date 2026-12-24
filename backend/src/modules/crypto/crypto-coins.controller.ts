import { Controller, Get, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { WorkspaceId } from '../../common/decorators/workspace.decorator';
import { WorkspaceAuth } from '../../common/decorators/workspace-auth.decorator';
import { SchemaBody } from '../../common/effect/schema-body';
import { SchemaParams, SchemaQuery } from '../../common/effect/schema-query';
import { SchemaResponse } from '../../common/effect/schema-response';
import { Permission } from '../../common/enums/permissions.enum';
import {
  CryptoCoinChoice,
  CryptoCoinChoiceBody,
  CryptoCoinParams,
  CryptoCoinSearchQuery,
  CryptoCoinSearchResult,
} from '../../contracts';
import type { User } from '../../entities/user.entity';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { CryptoCoinChoiceService } from './crypto-coin-choice.service';
import { CryptoCoinsService } from './crypto-coins.service';

/** Which coin a ticker outside the built-in list is, in this workspace. */
@Controller('crypto/coins')
export class CryptoCoinsController {
  constructor(
    private readonly coins: CryptoCoinsService,
    private readonly choice: CryptoCoinChoiceService,
  ) {}

  /** The coins a ticker may mean, for the user to pick one. Asks CoinGecko: a tight budget. */
  @Get('search')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @WorkspaceAuth(Permission.WALLET_VIEW)
  @SchemaResponse(CryptoCoinSearchResult)
  search(
    @WorkspaceId() workspaceId: string,
    @SchemaQuery(CryptoCoinSearchQuery) { ticker, name }: CryptoCoinSearchQuery,
  ) {
    return this.coins.search(workspaceId, ticker, name?.trim() || undefined);
  }

  /** Picks the coin; the rows that waited for it are booked and the portfolio rewritten. */
  @Put(':ticker')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @WorkspaceAuth(Permission.WALLET_EDIT)
  @SchemaResponse(CryptoCoinChoice)
  choose(
    @WorkspaceId() workspaceId: string,
    @CurrentUser() user: User,
    @SchemaParams(CryptoCoinParams) { ticker }: CryptoCoinParams,
    @SchemaBody(CryptoCoinChoiceBody) body: CryptoCoinChoiceBody,
  ) {
    return this.choice.choose(workspaceId, user.id, ticker, body.coingeckoId, body.tickerDiffers);
  }
}
