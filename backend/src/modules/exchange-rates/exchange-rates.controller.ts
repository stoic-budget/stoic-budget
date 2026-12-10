import { Controller, Get, Post } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { AllowInVersion } from '../../common/decorators/allow-in-version.decorator';
import { WorkspaceId } from '../../common/decorators/workspace.decorator';
import { WorkspaceAuth } from '../../common/decorators/workspace-auth.decorator';
import { SchemaBody } from '../../common/effect/schema-body';
import { SchemaQuery } from '../../common/effect/schema-query';
import { SchemaResponse } from '../../common/effect/schema-response';
import { Permission } from '../../common/enums/permissions.enum';
import { currencyCodeOrDefault } from '../../common/utils/currency.util';
import { roundConvertedRow } from '../../common/utils/money.util';
import { clockToday } from '../../common/utils/workspace-clock.util';
import {
  BulkConversion,
  BulkConvertBody,
  ExchangeRateCoverage,
  ExchangeRateQuery,
  ExchangeRateQuote,
  ManualExchangeRate,
  ManualRateBody,
} from '../../contracts';
import { Workspace } from '../../entities/workspace.entity';
import { ExchangeRatesService } from './exchange-rates.service';
import { MANUAL_RATE_SET } from './manual-rate.event';

@Controller('exchange-rates')
export class ExchangeRatesController {
  constructor(
    private readonly exchangeRatesService: ExchangeRatesService,
    @InjectRepository(Workspace)
    private readonly workspaceRepository: Repository<Workspace>,
    // Last and optional so a test that builds the controller by hand needs none.
    private readonly events?: EventEmitter2,
  ) {}

  /**
   * The rate, or `missing: true` with a null rate when none exists — never a silent 1.
   * The workspace's hand-entered rates count.
   */
  @Get()
  @WorkspaceAuth(Permission.TRANSACTION_VIEW)
  @SchemaResponse(ExchangeRateQuote)
  async getRate(
    @WorkspaceId() workspaceId: string,
    @SchemaQuery(ExchangeRateQuery) { from, to, date }: ExchangeRateQuery,
  ) {
    const rateDate = date ? new Date(date) : undefined;
    const quote = await this.exchangeRatesService.getRateQuote(from, to, rateDate, { workspaceId });
    return {
      from: from.toUpperCase(),
      to: to.toUpperCase(),
      rate: quote?.rate ?? null,
      date: date ?? null,
      rateDate: quote?.rateDate ?? null,
      stale: quote?.stale ?? false,
      missing: quote === null,
    };
  }

  /** Every currency in this workspace's rows and whether a rate to the workspace currency exists. */
  @Get('coverage')
  @WorkspaceAuth(Permission.REPORT_VIEW)
  @SchemaResponse(ExchangeRateCoverage)
  async coverage(@WorkspaceId() workspaceId: string) {
    const workspace = await this.workspaceRepository.findOne({
      where: { id: workspaceId },
      select: {
        currency: true,
      },
    });
    const currency = currencyCodeOrDefault(workspace?.currency);
    const currencies = await this.exchangeRatesService.coverageForWorkspace(workspaceId, currency);
    return {
      currency,
      today: await clockToday(this.workspaceRepository, workspaceId),
      currencies,
      missing: currencies
        .filter(item => item.rate === null && !item.to)
        .map(item => item.currency),
    };
  }

  /** A rate entered by hand for one day; wins over the provider for that day, in this workspace. */
  @Post('manual')
  @WorkspaceAuth(Permission.WORKSPACE_SETTINGS_MANAGE)
  @SchemaResponse(ManualExchangeRate)
  async setManual(
    @WorkspaceId() workspaceId: string,
    @SchemaBody(ManualRateBody) dto: ManualRateBody,
  ) {
    const saved = await this.exchangeRatesService.setManualRate(
      workspaceId,
      dto.from,
      dto.to,
      dto.rate,
      dto.date ?? undefined,
    );
    await this.events?.emitAsync(MANUAL_RATE_SET, { workspaceId });
    return saved;
  }

  // Only reads: answered in a past version and on a demo.
  @AllowInVersion()
  @Post('convert')
  @WorkspaceAuth(Permission.TRANSACTION_VIEW)
  @SchemaResponse(BulkConversion)
  async bulkConvert(
    @WorkspaceId() workspaceId: string,
    @SchemaBody(BulkConvertBody) dto: BulkConvertBody,
  ) {
    // Each item at its own day's rate; a missing rate is null and said (`missing`), never 1:1.
    // One lookup per distinct currency and day, however many amounts ask for it.
    const lookups = new Map<string, Promise<number | null>>();
    const rateOf = (currency: string, date: string | null | undefined) => {
      const key = `${currency}:${date ?? ''}`;
      const found =
        lookups.get(key) ??
        this.exchangeRatesService.getRateOrNull(
          currency,
          dto.targetCurrency,
          date ? new Date(date) : undefined,
          workspaceId,
        );
      lookups.set(key, found);
      return found;
    };
    const results = await Promise.all(
      dto.items.map(async ({ amount, currency, date }) => {
        const rate = await rateOf(currency, date);
        const missing = rate === null;
        return {
          // One rounding, once per row, in the target's digits: what the reports add up.
          converted: rate === null ? null : roundConvertedRow(amount * rate, dto.targetCurrency),
          rate,
          source: 'exchange-rates-service',
          missing,
        };
      }),
    );
    return { targetCurrency: dto.targetCurrency, results };
  }
}
