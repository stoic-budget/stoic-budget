import { readFile, unlink } from 'node:fs/promises';
import { resolve as resolvePath, sep } from 'node:path';
import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Post,
  Put,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { WorkspaceId, WorkspaceMemberId } from '../../common/decorators/workspace.decorator';
import { WorkspaceAuth } from '../../common/decorators/workspace-auth.decorator';
import { SchemaBody } from '../../common/effect/schema-body';
import { SchemaParams, SchemaQuery } from '../../common/effect/schema-query';
import { SchemaResponse } from '../../common/effect/schema-response';
import { Permission } from '../../common/enums/permissions.enum';
import { appError } from '../../common/errors/app-error';
import { resolveUploadsDir } from '../../common/utils/uploads.util';
import { multerConfig } from '../../config/multer.config';
import {
  ConnectCryptoWalletBody,
  CryptoAddressNameBody,
  CryptoAddressNamed,
  CryptoCoinDetail,
  CryptoCoinDetailParams,
  CryptoGains,
  CryptoGainsByOwner,
  CryptoGainsQuery,
  CryptoHistory,
  CryptoHistoryQuery,
  CryptoHoldingParams,
  CryptoIconParams,
  CryptoIconQuery,
  CryptoNetworkList,
  CryptoRemoved,
  CryptoSummary,
  CryptoSummaryQuery,
  CryptoSyncResult,
  CryptoTransactionList,
  CryptoTransactionParams,
  CryptoTransactionsQuery,
  CryptoWallet,
  CryptoWalletList,
  CryptoWalletParams,
  ExchangeImportResult,
  ManualHoldingBody,
} from '../../contracts';
import type { User } from '../../entities/user.entity';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { CryptoService } from './crypto.service';
import { CryptoAddressNamesService } from './crypto-address-names.service';
import { CryptoCoinDetailService } from './crypto-coin-detail.service';
import { CryptoIconsService } from './crypto-icons.service';
import { CryptoImportService } from './crypto-import.service';

@Controller('crypto')
export class CryptoController {
  constructor(
    private readonly cryptoService: CryptoService,
    private readonly importService: CryptoImportService,
    private readonly iconsService: CryptoIconsService,
    private readonly addressNames: CryptoAddressNamesService,
    private readonly coinDetail: CryptoCoinDetailService,
  ) {}

  /**
   * The coin's own logo. No workspace scope: a logo carries no tenant data, and
   * the global auth guard still requires a signed-in user, so this is not an open
   * proxy. A holdings table renders one image per row, which the API rate limit
   * is not sized for.
   */
  @Get('icon/:asset')
  @SkipThrottle()
  async getIcon(
    @SchemaParams(CryptoIconParams) { asset }: CryptoIconParams,
    @SchemaQuery(CryptoIconQuery) { id }: CryptoIconQuery,
    @Res() res: Response,
  ) {
    const icon = await this.iconsService.fetchIcon(asset, id);
    if (icon.status === 'invalid') {
      throw new BadRequestException(appError('CRYPTO_TICKER_INVALID'));
    }
    // 404 rather than a placeholder: it fires the <img> error handler, which is
    // how the page falls back to the monogram.
    if (icon.status === 'missing') {
      throw new NotFoundException(appError('CRYPTO_ICON_NOT_FOUND'));
    }
    // A rate limit is no failed request to the page: an empty picture, asked again next time.
    if (icon.status === 'unavailable') {
      res.setHeader('Cache-Control', 'no-store');
      res.status(204).end();
      return;
    }

    res.setHeader('Content-Type', icon.contentType);
    // private: the response sits behind the session cookie.
    res.setHeader('Cache-Control', 'private, max-age=2592000');
    return res.send(icon.body);
  }

  @Get('wallets')
  @WorkspaceAuth(Permission.WALLET_VIEW)
  @SchemaResponse(CryptoWalletList)
  async findAll(@WorkspaceId() workspaceId: string) {
    return this.cryptoService.findAll(workspaceId);
  }

  @Get('networks')
  @WorkspaceAuth(Permission.WALLET_VIEW)
  @SchemaResponse(CryptoNetworkList)
  getNetworks() {
    return this.cryptoService.getNetworks();
  }

  @Get('summary')
  @WorkspaceAuth(Permission.WALLET_VIEW)
  @SchemaResponse(CryptoSummary)
  async getSummary(
    @WorkspaceId() workspaceId: string,
    @SchemaQuery(CryptoSummaryQuery) query: CryptoSummaryQuery,
  ) {
    return this.cryptoService.getSummary(workspaceId, Math.min(query.days ?? 30, 365), query.month);
  }

  @Get('transactions')
  @WorkspaceAuth(Permission.WALLET_VIEW)
  @SchemaResponse(CryptoTransactionList)
  async getRecentTransactions(
    @WorkspaceId() workspaceId: string,
    @SchemaQuery(CryptoTransactionsQuery) query: CryptoTransactionsQuery,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    const limit = Math.min(query.limit ?? 20, 100);
    return query.asset
      ? this.coinDetail.transactions(workspaceId, query.asset, limit, selfMemberId)
      : this.cryptoService.getRecentTransactions(workspaceId, limit, selfMemberId);
  }

  /** Names the transfer's counterparty address: every transfer with that whole address follows. */
  @Put('transactions/:id/address-name')
  @WorkspaceAuth(Permission.TRANSACTION_EDIT)
  @SchemaResponse(CryptoAddressNamed)
  async nameAddress(
    @WorkspaceId() workspaceId: string,
    @CurrentUser() user: User,
    @WorkspaceMemberId() viewer: string | null,
    @SchemaParams(CryptoTransactionParams) { id }: CryptoTransactionParams,
    @SchemaBody(CryptoAddressNameBody) body: CryptoAddressNameBody,
  ) {
    return this.addressNames.name(workspaceId, user.id, viewer, id, body.name, body.countTransfers);
  }

  @Get('history')
  @WorkspaceAuth(Permission.WALLET_VIEW)
  @SchemaResponse(CryptoHistory)
  async getHistory(
    @WorkspaceId() workspaceId: string,
    @SchemaQuery(CryptoHistoryQuery) query: CryptoHistoryQuery,
  ) {
    return this.cryptoService.getHistory(workspaceId, Math.min(query.days ?? 90, 1825));
  }

  /**
   * What was sold in a year and what it had cost — the rows a capital gains
   * return is built from. Without a year, the whole history.
   */
  @Get('gains')
  @WorkspaceAuth(Permission.WALLET_VIEW)
  @SchemaResponse(CryptoGains)
  async getGains(
    @WorkspaceId() workspaceId: string,
    @SchemaQuery(CryptoGainsQuery) query: CryptoGainsQuery,
  ) {
    return this.cryptoService.getGains(workspaceId, yearRange(query.year));
  }

  /**
   * The same sales, split by whose wallet they happened in. A tax allowance
   * belongs to a person, so two members' sales are never added into one.
   * A move from one member's wallet to another's is no sale for the sender: the
   * receiver gets the sender's lots with their cost and acquisition date carried
   * over (not a tax opinion on gifts or transfers between persons). The
   * workspace-wide `gains` totals do not change. Fees land in the bucket of the
   * wallet that paid them.
   */
  @Get('gains/by-owner')
  @WorkspaceAuth(Permission.WALLET_VIEW)
  @SchemaResponse(CryptoGainsByOwner)
  async getGainsByOwner(
    @WorkspaceId() workspaceId: string,
    @SchemaQuery(CryptoGainsQuery) query: CryptoGainsQuery,
  ) {
    return this.cryptoService.getGainsByOwner(workspaceId, yearRange(query.year));
  }

  /**
   * One coin's card: the holdings row's figures, where it is held, a year of prices with the
   * purchases and sales on them. The only read that asks CoinGecko for a price history.
   */
  @Get('holdings/:asset')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @WorkspaceAuth(Permission.WALLET_VIEW)
  @SchemaResponse(CryptoCoinDetail)
  getCoin(
    @WorkspaceId() workspaceId: string,
    @SchemaParams(CryptoCoinDetailParams) { asset }: CryptoCoinDetailParams,
  ) {
    return this.coinDetail.detail(workspaceId, asset);
  }

  @Post('holdings')
  @WorkspaceAuth(Permission.WALLET_CREATE)
  @SchemaResponse(CryptoWallet)
  async upsertHolding(
    @SchemaBody(ManualHoldingBody) dto: ManualHoldingBody,
    @WorkspaceId() workspaceId: string,
    @CurrentUser() user: User,
  ) {
    return this.cryptoService.upsertManualHolding(workspaceId, user.id, dto);
  }

  @Delete('holdings/:asset')
  @WorkspaceAuth(Permission.WALLET_DELETE)
  @SchemaResponse(CryptoRemoved)
  async removeHolding(
    @SchemaParams(CryptoHoldingParams) { asset }: CryptoHoldingParams,
    @WorkspaceId() workspaceId: string,
    @CurrentUser() user: User,
  ) {
    await this.cryptoService.removeManualHolding(workspaceId, user.id, asset);
    return { success: true };
  }

  /**
   * A history export from Coinbase, Binance or Kraken. The file is read and
   * deleted; only the movements it describes are kept.
   */
  @Post('import')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @WorkspaceAuth(Permission.WALLET_CREATE)
  @UseInterceptors(FileInterceptor('file', multerConfig))
  @SchemaResponse(ExchangeImportResult)
  async importExchangeCsv(
    // `unknown`, not `Express.Multer.File`: the decorator's emitted metadata would
    // reference a namespace that exists only in the type system.
    @UploadedFile() file: unknown,
    @WorkspaceId() workspaceId: string,
    @CurrentUser() user: User,
  ) {
    const path = uploadedPath(file);
    // Multer writes every upload under the uploads directory; refuse any other path.
    if (!path?.startsWith(`${resolvePath(resolveUploadsDir())}${sep}`)) {
      throw new BadRequestException(appError('CRYPTO_FILE_NOT_PROVIDED'));
    }
    try {
      const csv = await readFile(path, 'utf-8');
      return await this.importService.importCsv(workspaceId, user.id, csv);
    } finally {
      await unlink(path).catch(() => undefined);
    }
  }

  // A key makes the backend read hundreds of addresses from a rate-limited explorer.
  @Post('wallets')
  @Throttle({ default: { limit: 6, ttl: 60000 } })
  @WorkspaceAuth(Permission.WALLET_CREATE)
  @SchemaResponse(CryptoWalletList)
  async connect(
    @SchemaBody(ConnectCryptoWalletBody) dto: ConnectCryptoWalletBody,
    @WorkspaceId() workspaceId: string,
    @CurrentUser() user: User,
  ) {
    return this.cryptoService.connect(workspaceId, user.id, dto);
  }

  // Each sync fans out to a rate-limited block explorer and a price API, so the
  // manual refresh button gets a tighter budget than an ordinary endpoint.
  @Post('wallets/:id/sync')
  @Throttle({ default: { limit: 6, ttl: 60000 } })
  @WorkspaceAuth(Permission.WALLET_EDIT)
  @SchemaResponse(CryptoSyncResult)
  async sync(
    @SchemaParams(CryptoWalletParams) { id }: CryptoWalletParams,
    @WorkspaceId() workspaceId: string,
    @CurrentUser() user: User,
  ) {
    return this.cryptoService.sync(workspaceId, id, user.id);
  }

  @Delete('wallets/:id')
  @WorkspaceAuth(Permission.WALLET_DELETE)
  @SchemaResponse(CryptoRemoved)
  async remove(
    @SchemaParams(CryptoWalletParams) { id }: CryptoWalletParams,
    @WorkspaceId() workspaceId: string,
    @CurrentUser() user: User,
  ) {
    await this.cryptoService.remove(workspaceId, id, user.id);
    return { success: true };
  }
}

/** Where multer put the upload, when it put one anywhere. */
function uploadedPath(file: unknown): string | null {
  const path = (file as { path?: unknown } | null)?.path;
  return typeof path === 'string' && path.length > 0 ? resolvePath(path) : null;
}

/** One calendar year, or no bounds (the whole history). */
function yearRange(year: number | undefined): { from?: string; to?: string } {
  return year === undefined ? {} : { from: `${year}-01-01`, to: `${year}-12-31` };
}
