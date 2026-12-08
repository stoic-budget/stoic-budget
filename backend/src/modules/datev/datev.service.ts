import { BadRequestException, Injectable, UnprocessableEntityException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { APP_NAME } from '../../common/brand';
import { appError } from '../../common/errors/app-error';
import { onlyCounted } from '../../common/utils/counted-transactions.util';
import { currencyCodeOrDefault } from '../../common/utils/currency.util';
import { toMinor } from '../../common/utils/money.util';
import {
  canReadPrivate,
  PRIVACY_VIEWER_PARAM,
  readablePrivateSql,
} from '../../common/utils/transaction-privacy.util';
import { readWorkspaceProfile } from '../../common/utils/workspace-profile.util';
import { Category } from '../../entities/category.entity';
import { Transaction, TransactionType } from '../../entities/transaction.entity';
import { VatStatus, Workspace } from '../../entities/workspace.entity';
import {
  WorkspaceServiceSettings,
  WorkspaceServiceSettingsKey,
} from '../../entities/workspace-service-settings.entity';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { toDateOnly } from '../tax/jurisdictions.service';
import type {
  Built,
  DatevMapping,
  DatevMappingRow,
  DatevPreview,
  DatevSettings,
} from './datev.types';
import {
  accountFor,
  DATEV_CONCEPTS,
  type DatevChart,
  type DatevConceptKey,
  suggestedConcept,
} from './datev-accounts';
import { assertBankAccounts, bankForChart } from './datev-bank';
import { inEuros } from './datev-euros';
import { type DatevBooking, datevFileContent, encodeWindows1252 } from './datev-format';
import { type DatevIssue, datevBookings } from './datev-split';

export type { DatevMapping, DatevMappingRow, DatevPreview, DatevSettings } from './datev.types';
export type { DatevIssue };

/** DATEV is a German (and Austrian) adviser system; elsewhere the export is not offered. */
const DATEV_COUNTRIES: ReadonlySet<string> = new Set(['DE', 'AT']);
const ACCOUNT_PATTERN = /^[0-9]{1,9}$/;
const MAX_BOOKINGS = 99_999;

/**
 * Books the period's transactions as a DATEV Buchungsstapel for the user's
 * tax adviser: each row against the bank account, with the account its
 * category is mapped to, and the tax key DATEV expects for its VAT.
 *
 * Only confirmed category mappings are exported — choosing the account is
 * bookkeeping the user or the adviser decides (StBerG § 2), so a suggestion
 * never goes out on its own.
 */
@Injectable()
export class DatevService {
  constructor(
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    @InjectRepository(Category)
    private readonly categoryRepository: Repository<Category>,
    @InjectRepository(Workspace)
    private readonly workspaceRepository: Repository<Workspace>,
    @InjectRepository(WorkspaceServiceSettings)
    private readonly settingsRepository: Repository<WorkspaceServiceSettings>,
    private readonly exchangeRatesService: ExchangeRatesService,
  ) {}

  async getSettings(workspaceId: string): Promise<DatevSettings> {
    const [row, workspace] = await Promise.all([
      this.settingsRepository.findOne({
        where: { workspaceId, key: WorkspaceServiceSettingsKey.DATEV },
      }),
      this.loadWorkspace(workspaceId),
    ]);
    const config = (row?.config ?? {}) as Partial<DatevSettings>;
    const chart: DatevChart = config.chart === '04' ? '04' : '03';
    return {
      available:
        DATEV_COUNTRIES.has(workspace.taxJurisdiction?.code ?? '') &&
        readWorkspaceProfile(workspace) !== 'home',
      chart,
      consultantNumber: config.consultantNumber ?? null,
      clientNumber: config.clientNumber ?? null,
      bankAccount: bankForChart(config.bankAccount ?? null, chart) ?? accountFor('bank', chart),
      accounts: config.accounts ?? {},
      bankAccounts: config.bankAccounts ?? {},
    };
  }

  async saveSettings(
    workspaceId: string,
    input: {
      chart: DatevChart;
      consultantNumber: number | null;
      clientNumber: number | null;
      bankAccount: string | null;
      accounts?: Record<string, string>;
      bankAccounts?: Record<string, string>;
    },
    userId?: string,
  ): Promise<DatevSettings> {
    const current = await this.getSettings(workspaceId);
    // A mapping belongs to one chart: the same number means something else in the other.
    const sameChart = input.chart === current.chart;
    const accounts = input.accounts ?? (sameChart ? current.accounts : {});
    const bankAccounts = input.bankAccounts ?? (sameChart ? current.bankAccounts : {});
    assertBankAccounts(bankAccounts);
    const ids = Object.keys(accounts);
    for (const [categoryId, account] of Object.entries(accounts)) {
      if (!ACCOUNT_PATTERN.test(account)) {
        throw new BadRequestException(appError('DATEV_CATEGORY_ACCOUNT_INVALID', { categoryId }));
      }
    }
    if (ids.length > 0) {
      const owned = await this.categoryRepository.count({ where: { workspaceId, id: In(ids) } });
      if (owned !== ids.length) {
        throw new BadRequestException(appError('TAX_CATEGORIES_NOT_IN_WORKSPACE'));
      }
    }

    const existing = await this.settingsRepository.findOne({
      where: { workspaceId, key: WorkspaceServiceSettingsKey.DATEV },
    });
    await this.settingsRepository.save({
      ...(existing ?? {}),
      workspaceId,
      key: WorkspaceServiceSettingsKey.DATEV,
      config: {
        chart: input.chart,
        consultantNumber: input.consultantNumber,
        clientNumber: input.clientNumber,
        bankAccount: bankForChart(input.bankAccount, input.chart),
        accounts,
        bankAccounts,
      },
      updatedByUserId: userId ?? null,
    });
    return this.getSettings(workspaceId);
  }

  /** Every category the year booked to, its account if mapped, and a suggestion if not. */
  async getMapping(
    workspaceId: string,
    year: number,
    viewerMemberId: string | null = null,
  ): Promise<DatevMapping> {
    const [settings, workspace] = await Promise.all([
      this.getSettings(workspaceId),
      this.loadWorkspace(workspaceId),
    ]);
    const counts: Array<{ categoryId: string; count: string }> = await onlyCounted(
      this.transactionRepository
        .createQueryBuilder('t')
        .select('t.categoryId', 'categoryId')
        .addSelect('COUNT(*)', 'count')
        .where('t.workspaceId = :workspaceId', { workspaceId })
        .andWhere('t.categoryId IS NOT NULL')
        .andWhere('t.transferPairId IS NULL')
        // Counts what the export would book for this viewer, which leaves
        // other members' private rows out.
        .andWhere(readablePrivateSql('t'), { [PRIVACY_VIEWER_PARAM]: viewerMemberId })
        .andWhere('t.transactionDate BETWEEN :from AND :to', {
          from: `${year}-01-01`,
          to: `${year}-12-31`,
        }),
      't',
    )
      .groupBy('t.categoryId')
      .getRawMany();
    const sources: Array<{ accountNumber: string; count: string }> = await onlyCounted(
      this.transactionRepository
        .createQueryBuilder('t')
        .innerJoin('t.statement', 's')
        .select('s.accountNumber', 'accountNumber')
        .addSelect('COUNT(*)', 'count')
        .where('t.workspaceId = :workspaceId', { workspaceId })
        .andWhere("COALESCE(s.accountNumber, '') <> ''")
        .andWhere('t.transferPairId IS NULL')
        .andWhere(readablePrivateSql('t'), { [PRIVACY_VIEWER_PARAM]: viewerMemberId })
        .andWhere('t.transactionDate BETWEEN :from AND :to', {
          from: `${year}-01-01`,
          to: `${year}-12-31`,
        }),
      't',
    )
      .groupBy('s.accountNumber')
      .getRawMany();
    const bankAccounts = sources
      .map(source => ({
        accountNumber: source.accountNumber,
        transactionCount: Number(source.count),
        account: settings.bankAccounts[source.accountNumber] ?? null,
      }))
      .sort((a, b) => b.transactionCount - a.transactionCount);
    if (counts.length === 0) {
      return { categories: [], bankAccounts };
    }
    const categories = await this.categoryRepository.find({
      where: { workspaceId, id: In(counts.map(row => row.categoryId)) },
    });
    const vatRegistered = workspace.vatStatus === VatStatus.REGISTERED;
    const rows = categories
      .map(category => {
        const concept = suggestedConcept(category.name, vatRegistered);
        return {
          categoryId: category.id,
          name: category.name,
          type: category.type,
          transactionCount: Number(counts.find(row => row.categoryId === category.id)?.count ?? 0),
          account: settings.accounts[category.id] ?? null,
          suggestion: concept
            ? {
                concept,
                account: accountFor(concept, settings.chart),
                name:
                  settings.chart === '03'
                    ? DATEV_CONCEPTS[concept].name03
                    : DATEV_CONCEPTS[concept].name04,
              }
            : null,
        };
      })
      .sort((a, b) => b.transactionCount - a.transactionCount);
    return { categories: rows, bankAccounts };
  }

  async preview(
    workspaceId: string,
    from: string,
    to: string,
    viewerMemberId: string | null,
  ): Promise<DatevPreview> {
    return (await this.build(workspaceId, from, to, viewerMemberId)).preview;
  }

  async exportFile(
    workspaceId: string,
    from: string,
    to: string,
    viewerMemberId: string | null,
  ): Promise<{ buffer: Buffer; fileName: string }> {
    const settings = await this.getSettings(workspaceId);
    const { bookings, preview } = await this.build(workspaceId, from, to, viewerMemberId);
    if (preview.missingSettings.length > 0) {
      throw new BadRequestException(appError('DATEV_SETTINGS_MISSING'));
    }
    // A row without a rate cannot be booked in euros, and a file that quietly
    // omits it would not match the books: refuse and name the currencies.
    if (preview.skipped.foreignCurrencies.length > 0) {
      throw new UnprocessableEntityException(
        appError('TAX_RETURN_MISSING_RATES', {
          count: preview.skipped.foreignCurrency,
          currencies: preview.skipped.foreignCurrencies.join(', '),
        }),
      );
    }
    const content = datevFileContent(
      {
        createdAt: new Date(),
        consultantNumber: settings.consultantNumber as number,
        clientNumber: settings.clientNumber as number,
        fiscalYearStart: `${from.slice(0, 4)}-01-01`,
        accountLength: 4,
        from,
        to,
        label: `${APP_NAME} ${from} – ${to}`,
        chart: settings.chart,
      },
      bookings,
    );
    return {
      buffer: encodeWindows1252(content),
      fileName: `EXTF_Buchungsstapel_${from.replace(/-/g, '')}_${to.replace(/-/g, '')}.csv`,
    };
  }

  private async build(
    workspaceId: string,
    from: string,
    to: string,
    viewerMemberId: string | null,
  ): Promise<Built> {
    if (to < from) {
      throw new BadRequestException(appError('TAX_PERIOD_END_BEFORE_START'));
    }
    // One file stays within one fiscal year, which for an EÜR filer is the calendar year.
    if (from.slice(0, 4) !== to.slice(0, 4)) {
      throw new BadRequestException(appError('DATEV_PERIOD_TOO_LONG'));
    }

    const [settings, workspace] = await Promise.all([
      this.getSettings(workspaceId),
      this.loadWorkspace(workspaceId),
    ]);
    const vatRegistered = workspace.vatStatus === VatStatus.REGISTERED;

    const rows = (
      await onlyCounted(
        this.transactionRepository
          .createQueryBuilder('t')
          .leftJoinAndSelect('t.category', 'c')
          .leftJoinAndSelect('t.privateCategory', 'pc')
          .leftJoinAndSelect('t.taxRate', 'r')
          .leftJoinAndSelect('t.statement', 'st')
          .where('t.workspaceId = :workspaceId', { workspaceId })
          // A transfer between the business's own accounts is not a booking against a category.
          .andWhere('t.transferPairId IS NULL')
          .andWhere('t.transactionDate BETWEEN :from AND :to', { from, to }),
        't',
      )
        .orderBy('t.transactionDate', 'ASC')
        .addOrderBy('t.id', 'ASC')
        .getMany()
    ).filter(row => canReadPrivate(row, viewerMemberId));

    const bookings: DatevBooking[] = [];
    const unmapped = new Map<string, { categoryId: string; name: string; count: number }>();
    const issues: DatevIssue[] = [];
    let uncategorized = 0;
    let foreignCurrency = 0;
    const noRate = new Set<string>();
    let converted = 0;
    // A row with no currency is in the workspace's.
    const ownCurrency = currencyCodeOrDefault(workspace.currency);

    for (const row of rows) {
      const raw =
        row.amount ?? (row.transactionType === TransactionType.INCOME ? row.credit : row.debit);
      const originalMinor = Math.abs(toMinor(Number(raw ?? 0)));
      if (originalMinor === 0) {
        continue;
      }
      // The batch is in euros: a row in another currency is booked at the
      // euro value of its own day, and says what it was in the text.
      const currency = currencyCodeOrDefault(row.currency, ownCurrency);
      const date = toDateOnly(row.transactionDate);
      const euros = await inEuros(
        this.exchangeRatesService,
        currency,
        originalMinor,
        date,
        workspaceId,
      );
      if (!euros) {
        foreignCurrency++;
        noRate.add(currency);
        continue;
      }
      const { amountMinor, suffix } = euros;
      if (!row.categoryId) {
        uncategorized++;
        continue;
      }
      const contraAccount = settings.accounts[row.categoryId];
      if (!contraAccount) {
        const entry = unmapped.get(row.categoryId) ?? {
          categoryId: row.categoryId,
          name: row.category?.name ?? '—',
          count: 0,
        };
        entry.count++;
        unmapped.set(row.categoryId, entry);
        continue;
      }

      if (suffix) converted++;
      bookings.push(
        ...(await datevBookings(this.transactionRepository.manager, row, {
          amounts: { amountMinor, originalMinor, suffix },
          settings,
          vatRegistered,
          issues,
          contraAccount,
          date,
        })),
      );
    }

    if (bookings.length > MAX_BOOKINGS) {
      throw new BadRequestException(appError('DATEV_TOO_MANY_BOOKINGS', { max: MAX_BOOKINGS }));
    }

    return {
      bookings,
      preview: {
        bookings: bookings.length,
        skipped: {
          uncategorized,
          unmapped: [...unmapped.values()],
          foreignCurrency,
          foreignCurrencies: [...noRate].sort(),
        },
        converted,
        issues,
        missingSettings: [
          ...(settings.consultantNumber === null ? (['consultantNumber'] as const) : []),
          ...(settings.clientNumber === null ? (['clientNumber'] as const) : []),
        ],
      },
    };
  }

  private async loadWorkspace(workspaceId: string): Promise<Workspace> {
    const workspace = await this.workspaceRepository.findOne({
      where: { id: workspaceId },
      relations: { taxJurisdiction: true },
    });
    if (!workspace) {
      throw new BadRequestException(appError('WORKSPACE_NOT_FOUND'));
    }
    return workspace;
  }
}
