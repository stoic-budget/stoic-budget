import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';
import { toEnum } from '../../common/effect/to-enum';
import { appError } from '../../common/errors/app-error';
import { localDay } from '../../common/recurrence/date-only';
import { onlyCounted } from '../../common/utils/counted-transactions.util';
import { currencyCodeOrDefault } from '../../common/utils/currency.util';
import { roundToScale } from '../../common/utils/money.util';
import {
  readWorkspaceProfile,
  type WorkspaceProfile,
} from '../../common/utils/workspace-profile.util';
import type {
  BalanceAccountNode,
  BalanceSheetResponse,
  CreateBalanceAccountBody,
  ExportBalanceQuery,
  UpdateAccountClassificationBody,
  UpdateBalanceSnapshotBody,
} from '../../contracts';
import {
  ActorType,
  AuditAction,
  BalanceAccount,
  BalanceAccountType,
  BalanceSnapshot,
  CapitalRole,
  EntityType,
  RiskLevel,
  Statement,
  Transaction,
  Wallet,
  Workspace,
} from '../../entities';
import { DEBT_WALLET_TYPES } from '../../entities/wallet.entity';
import { AuditService } from '../audit/audit.service';
import {
  addAmount,
  type CurrencyAmounts,
  CurrencyConverter,
  normalizeCurrencyCode,
} from '../exchange-rates/currency-converter';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { balanceAccountName } from './balance-account-name';
import {
  cashWallets,
  walletsLeftOutOfNetWorth as leftOutWallets,
  seriesWallets,
  statementCashSeries,
  sumSeries,
  type WalletScope,
} from './balance-cash-series';
import { defaultAccountsFor } from './balance-default-accounts';
import { exportBalanceAsExcel, exportBalanceAsPdf } from './balance-export';
import { ACCOUNTING_ONLY_SECTIONS } from './balance-personal-accounts';
import { type CashSources, debtSeries, walletCashSeries } from './balance-wallet-series';
import { BalanceExportFormat } from './dto/export-balance.dto';
import { coveredRowsBalances, unassignedRowsSeries } from './unassigned-rows';

const OPENING_BALANCES_CODE = 'EQUITY_OPENING_BALANCES';

/** The one line whose risk is fixed rather than chosen. */
export const CASH_ACCOUNT_CODE = 'ASSET_CASH';

/** The liability line the credit cards and loans on the Accounts page fill. */
export const DEBTS_ACCOUNT_CODE = 'LIABILITY_ACCOUNT_DEBTS';

@Injectable()
export class BalanceService {
  constructor(
    @InjectRepository(BalanceAccount)
    private readonly balanceAccountRepository: Repository<BalanceAccount>,
    @InjectRepository(BalanceSnapshot)
    private readonly balanceSnapshotRepository: Repository<BalanceSnapshot>,
    @InjectRepository(Wallet)
    private readonly walletRepository: Repository<Wallet>,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    @InjectRepository(Statement)
    private readonly statementRepository: Repository<Statement>,
    @InjectRepository(Workspace)
    private readonly workspaceRepository: Repository<Workspace>,
    private readonly auditService: AuditService,
    private readonly exchangeRatesService: ExchangeRatesService,
  ) {}

  /** Where the cash and debt series read rows and day rates. */
  private get cashSources(): CashSources {
    return { transactions: this.transactionRepository, exchangeRates: this.exchangeRatesService };
  }

  private normalizeCurrency(currency: string | null | undefined): string {
    return currencyCodeOrDefault(currency);
  }

  private async getWorkspaceCurrency(workspaceId: string): Promise<string> {
    const workspace = await this.workspaceRepository.findOne({
      where: { id: workspaceId },
      select: { currency: true },
    });
    return this.normalizeCurrency(workspace?.currency);
  }

  private resolveDate(date?: string): string {
    if (!date) {
      return localDay(new Date());
    }

    const asDate = new Date(date);
    if (Number.isNaN(asDate.getTime())) {
      throw new BadRequestException(appError('BALANCE_DATE_INVALID'));
    }

    return asDate.toISOString().split('T')[0];
  }

  private toNumber(value: unknown): number {
    if (typeof value === 'number') {
      return Number.isFinite(value) ? value : 0;
    }
    if (typeof value === 'string') {
      const parsed = Number.parseFloat(value);
      return Number.isFinite(parsed) ? parsed : 0;
    }
    return 0;
  }

  private round(value: number): number {
    return roundToScale(value);
  }

  private resolveAccountName(node: BalanceAccountNode, locale?: string): string {
    return balanceAccountName(node, locale);
  }

  private localizeTree(nodes: BalanceAccountNode[], locale?: string): void {
    for (const node of nodes) {
      node.name = this.resolveAccountName(node, locale);
      if (node.children.length > 0) {
        this.localizeTree(node.children, locale);
      }
    }
  }

  private async ensureSeeded(workspaceId: string): Promise<void> {
    const count = await this.balanceAccountRepository.count({ where: { workspaceId } });
    if (count > 0) {
      return;
    }

    await this.seedDefaultAccounts(workspaceId);
  }

  private async getLatestSnapshotMap(
    workspaceId: string,
    snapshotDate: string,
  ): Promise<Map<string, BalanceSnapshot>> {
    const snapshots = await this.balanceSnapshotRepository
      .createQueryBuilder('snapshot')
      .where('snapshot.workspaceId = :workspaceId', { workspaceId })
      .andWhere('snapshot.snapshotDate <= :snapshotDate', { snapshotDate })
      .orderBy('snapshot.accountId', 'ASC')
      .addOrderBy('snapshot.snapshotDate', 'DESC')
      .addOrderBy('snapshot.updatedAt', 'DESC')
      .getMany();

    const latestByAccount = new Map<string, BalanceSnapshot>();
    for (const snapshot of snapshots) {
      if (!latestByAccount.has(snapshot.accountId)) {
        latestByAccount.set(snapshot.accountId, snapshot);
      }
    }

    return latestByAccount;
  }

  /**
   * What stood in the accounts before their first row, and in the banks no account holds, that
   * the rows do not explain: each active account's opening balance (a debt's is negative), plus
   * the closing balance of each bank no account holds, less the rows that balance contains.
   */
  private async getOpeningBalances(workspaceId: string, date: string): Promise<CurrencyAmounts> {
    const [wallets, banks, covered] = await Promise.all([
      this.walletRepository.find({
        where: { workspaceId, isActive: true },
        select: { id: true, initialBalance: true, currency: true },
      }),
      statementCashSeries(this.statementRepository, workspaceId, [date]),
      coveredRowsBalances(this.transactionRepository, workspaceId, date),
    ]);
    const openings: CurrencyAmounts = new Map();
    for (const wallet of wallets) {
      addAmount(
        openings,
        normalizeCurrencyCode(wallet.currency),
        this.toNumber(wallet.initialBalance),
      );
    }
    for (const [currency, amount] of banks.get(date) ?? []) {
      addAmount(openings, currency, amount);
    }
    for (const [currency, amount] of covered) {
      addAmount(openings, currency, -amount);
    }
    return openings;
  }

  private async getRetainedEarnings(workspaceId: string, date: string): Promise<CurrencyAmounts> {
    const rows = await onlyCounted(
      this.transactionRepository
        .createQueryBuilder('transaction')
        .leftJoin('transaction.statement', 'statement')
        .select('transaction.currency', 'currency')
        .addSelect('COALESCE(SUM(transaction.credit), 0)', 'totalCredit')
        .addSelect('COALESCE(SUM(transaction.debit), 0)', 'totalDebit')
        .where('transaction.workspaceId = :workspaceId', { workspaceId }),
      'transaction',
    )
      .andWhere('transaction.transactionDate <= :date', { date })
      // Rows of a statement in the trash are not part of the books.
      .andWhere('(transaction.statementId IS NULL OR statement.deletedAt IS NULL)')
      .groupBy('transaction.currency')
      .getRawMany<{ currency: string; totalCredit: string; totalDebit: string }>();

    const earnings: CurrencyAmounts = new Map();
    for (const row of rows) {
      addAmount(
        earnings,
        normalizeCurrencyCode(row.currency),
        this.toNumber(row.totalCredit) - this.toNumber(row.totalDebit),
      );
    }
    return earnings;
  }

  private async getAutoComputedCashBalance(workspaceId: string, date: string, noRate: Set<string>) {
    const series = await this.getCashSeries(workspaceId, [date], {}, noRate);
    return series.get(date) ?? new Map();
  }

  /**
   * Cash at each of `dates` (ascending), per currency, in one pass instead of
   * one query per date. The balance sheet asks for one date, the net worth
   * chart for its sample points; both read the same rule from here:
   *
   * - every active account that is not a debt, whoever created it: its
   *   opening balance plus the movements booked to it;
   * - plus, for bank statements no account holds, the closing balance of the
   *   latest statement of each bank account;
   * - plus the counted rows booked to no account that no such statement covers.
   *
   * All together, so creating the first account moves money between the two
   * parts instead of dropping every other bank from the total. Debts (cards,
   * loans) are liabilities, not negative cash. Statements in the trash, and
   * their rows, are left out. Net worth asks with `NET_WORTH_SCOPE`, which
   * leaves out the accounts set not to count in it; the sheet keeps them all.
   * Currencies of account rows left out for want of a rate go into `missing`.
   */
  async getCashSeries(
    workspaceId: string,
    dates: string[],
    scope: WalletScope = {},
    missing?: Set<string>,
  ): Promise<Map<string, CurrencyAmounts>> {
    const wallets = await cashWallets(this.walletRepository, workspaceId, scope);

    const [walletSeries, statementSeries, unassignedSeries] = await Promise.all([
      walletCashSeries(this.cashSources, workspaceId, wallets, dates, missing),
      statementCashSeries(this.statementRepository, workspaceId, dates),
      unassignedRowsSeries(this.transactionRepository, workspaceId, dates),
    ]);
    return sumSeries(dates, sumSeries(dates, walletSeries, statementSeries), unassignedSeries);
  }

  /** Ids of the accounts net worth would read but that are set not to count in it. */
  walletsLeftOutOfNetWorth(workspaceId: string): Promise<string[]> {
    return leftOutWallets(this.walletRepository, workspaceId);
  }

  /**
   * What the active credit cards and loans owe at each of `dates`, per
   * currency, as positive amounts: the liability side of what cash leaves out.
   * `total` is all of them, `cards` the cards' part, both from one walk.
   */
  async getDebtSeries(
    workspaceId: string,
    dates: string[],
    scope: WalletScope = {},
    missing?: Set<string>,
  ) {
    const where = { type: In([...DEBT_WALLET_TYPES]) };
    const debts = await seriesWallets(this.walletRepository, workspaceId, where, scope);
    return debtSeries(this.cashSources, workspaceId, debts, dates, missing);
  }

  /**
   * Sets how a balance line behaves and how risky it is. Both are the user's
   * judgement, so this only records what they chose — nothing is inferred
   * from the account's type or sub-type.
   *
   * Cash is refused: it is the zero-risk anchor the allocation rule measures
   * everything else against, and letting it be labelled anything else would
   * make the rule meaningless.
   */
  async updateAccountClassification(
    userId: string,
    workspaceId: string,
    accountId: string,
    dto: UpdateAccountClassificationBody,
  ) {
    const account = await this.balanceAccountRepository.findOne({
      where: { id: accountId, workspaceId },
    });

    if (!account) {
      throw new NotFoundException(appError('BALANCE_ACCOUNT_NOT_FOUND'));
    }

    if (account.code === CASH_ACCOUNT_CODE) {
      throw new BadRequestException(appError('BALANCE_CASH_NOT_CLASSIFIABLE'));
    }

    const before = { capitalRole: account.capitalRole, riskLevel: account.riskLevel };

    if (dto.capitalRole !== undefined) {
      account.capitalRole = toEnum(CapitalRole, dto.capitalRole);
    }
    if (dto.riskLevel !== undefined) {
      account.riskLevel = toEnum(RiskLevel, dto.riskLevel);
    }

    await this.balanceAccountRepository.save(account);

    // Risk classification decides whether the 80/20 warning fires, so a change
    // to it is audited the same way a snapshot edit is.
    await this.auditService.createEvent({
      workspaceId,
      actorType: ActorType.USER,
      actorId: userId,
      entityType: EntityType.WORKSPACE,
      entityId: workspaceId,
      action: AuditAction.UPDATE,
      meta: {
        kind: 'balance_account_classification',
        accountId: account.id,
        accountCode: account.code,
      },
      diff: {
        before,
        after: { capitalRole: account.capitalRole, riskLevel: account.riskLevel },
      },
    });

    return {
      id: account.id,
      code: account.code,
      capitalRole: account.capitalRole,
      riskLevel: account.riskLevel,
    };
  }

  /**
   * Adds a custom line (e.g. a specific loan) under a section the user is
   * allowed to expand. Type/sub-type are inherited from the parent so the
   * new line lands on the correct side of the sheet automatically — only
   * `LIABILITY_BORROWED` is seeded as expandable today, which is what scopes
   * this to debts without hardcoding a debt-specific concept.
   */
  async createCustomAccount(userId: string, workspaceId: string, dto: CreateBalanceAccountBody) {
    const parent = await this.balanceAccountRepository.findOne({
      where: { id: dto.parentId, workspaceId },
    });

    if (!parent) {
      throw new NotFoundException(appError('BALANCE_ACCOUNT_NOT_FOUND'));
    }

    if (!parent.isExpandable) {
      throw new BadRequestException(appError('BALANCE_SECTION_NO_CUSTOM_ACCOUNTS'));
    }

    const siblingCount = await this.balanceAccountRepository.count({
      where: { workspaceId, parentId: parent.id },
    });

    const account = this.balanceAccountRepository.create({
      workspaceId,
      parentId: parent.id,
      code: `CUSTOM_${randomUUID()}`,
      name: dto.name,
      nameEn: dto.nameEn ?? null,
      nameKk: dto.nameKk ?? null,
      accountType: parent.accountType,
      subType: parent.subType,
      isEditable: true,
      isAutoComputed: false,
      isSystem: false,
      isExpandable: false,
      position: siblingCount,
    });

    const saved = await this.balanceAccountRepository.save(account);

    await this.auditService.createEvent({
      workspaceId,
      actorType: ActorType.USER,
      actorId: userId,
      entityType: EntityType.WORKSPACE,
      entityId: workspaceId,
      action: AuditAction.CREATE,
      meta: {
        kind: 'balance_account',
        accountId: saved.id,
        parentId: parent.id,
      },
      diff: { before: null, after: { name: saved.name, parentId: parent.id } },
    });

    return {
      id: saved.id,
      code: saved.code,
      name: saved.name,
      nameEn: saved.nameEn,
      nameKk: saved.nameKk,
      parentId: saved.parentId,
      accountType: saved.accountType,
      subType: saved.subType,
      position: saved.position,
    };
  }

  /** System accounts (the seeded sheet structure) can never be removed. */
  async deleteCustomAccount(userId: string, workspaceId: string, accountId: string): Promise<void> {
    const account = await this.balanceAccountRepository.findOne({
      where: { id: accountId, workspaceId },
    });

    if (!account) {
      return;
    }

    if (account.isSystem) {
      throw new BadRequestException(appError('BALANCE_SYSTEM_ACCOUNT_LOCKED'));
    }

    await this.balanceAccountRepository.remove(account);

    await this.auditService.createEvent({
      workspaceId,
      actorType: ActorType.USER,
      actorId: userId,
      entityType: EntityType.WORKSPACE,
      entityId: workspaceId,
      action: AuditAction.DELETE,
      meta: {
        kind: 'balance_account',
        accountId,
      },
      diff: { before: { name: account.name, parentId: account.parentId }, after: null },
    });
  }

  /**
   * Gives a workspace its chart of accounts the first time anything reads it.
   * Which chart depends on the profile: a household gets the one written in
   * its own words, a business the one it files with.
   */
  async seedDefaultAccounts(workspaceId: string): Promise<void> {
    const existing = await this.balanceAccountRepository.count({ where: { workspaceId } });
    if (existing > 0) {
      return;
    }

    const workspace = await this.workspaceRepository.findOne({
      where: { id: workspaceId },
      select: { id: true, settings: true },
    });
    const definitions = defaultAccountsFor(readWorkspaceProfile(workspace));

    // Сидим в одной транзакции: два одновременных первых захода в новый воркспейс
    // оба проходили count===0, и проигравший падал на UQ_balance_accounts_workspace_code
    // посреди цикла, оставляя дерево счетов навсегда неполным.
    try {
      await this.balanceAccountRepository.manager.transaction(async manager => {
        const accounts = manager.getRepository(BalanceAccount);
        const parentByCode = new Map<string, BalanceAccount>();

        for (const definition of definitions) {
          const parentId = definition.parentCode
            ? (parentByCode.get(definition.parentCode)?.id ?? null)
            : null;

          const account = accounts.create({
            workspaceId,
            parentId,
            code: definition.code,
            name: definition.name,
            nameEn: definition.nameEn,
            nameKk: definition.nameKk,
            accountType: definition.accountType,
            subType: definition.subType,
            isEditable: definition.isEditable ?? true,
            isAutoComputed: definition.isAutoComputed ?? false,
            autoSource: definition.autoSource ?? null,
            position: definition.position,
            isSystem: true,
            isExpandable: definition.isExpandable ?? false,
          });

          const saved = await accounts.save(account);
          parentByCode.set(definition.code, saved);
        }
      });
    } catch (error) {
      // Unique violation — параллельный запрос уже засеял: это успех, не ошибка.
      const code =
        (error as { driverError?: { code?: string }; code?: string })?.driverError?.code ??
        (error as { code?: string })?.code;
      if (code === '23505') {
        return;
      }
      throw error;
    }
  }

  async getBalanceSheet(
    workspaceId: string,
    date?: string,
    locale?: string,
  ): Promise<BalanceSheetResponse> {
    await this.ensureSeeded(workspaceId);

    const snapshotDate = this.resolveDate(date);
    // Account rows left out of cash or debts for want of a rate on their day.
    const leftOutRates = new Set<string>();
    const [accounts, snapshotsMap, cash, debts, retainedEarnings, openings, currency, profile] =
      await Promise.all([
        this.balanceAccountRepository.find({
          where: { workspaceId },
          order: {
            position: 'ASC',
            createdAt: 'ASC',
          },
        }),
        this.getLatestSnapshotMap(workspaceId, snapshotDate),
        this.getAutoComputedCashBalance(workspaceId, snapshotDate, leftOutRates),
        this.getDebtSeries(workspaceId, [snapshotDate], {}, leftOutRates).then(
          ({ total }) => total.get(snapshotDate) ?? new Map<string, number>(),
        ),
        this.getRetainedEarnings(workspaceId, snapshotDate),
        this.getOpeningBalances(workspaceId, snapshotDate),
        this.getWorkspaceCurrency(workspaceId),
        this.getWorkspaceProfile(workspaceId),
      ]);

    const snapshotCurrency = (snapshot: BalanceSnapshot) =>
      normalizeCurrencyCode(snapshot.currency || currency);
    const converter = await CurrencyConverter.load(
      this.exchangeRatesService,
      currency,
      [
        ...cash.keys(),
        ...debts.keys(),
        ...retainedEarnings.keys(),
        ...openings.keys(),
        ...[...snapshotsMap.values()].map(snapshotCurrency),
      ].map(code => ({ currency: code, date: snapshotDate })),
      workspaceId,
    );

    const autoAmountsByCode = new Map<string, number>([
      ['ASSET_CASH', converter.convertAll(cash, snapshotDate)],
      [DEBTS_ACCOUNT_CODE, converter.convertAll(debts, snapshotDate)],
      ['EQUITY_RETAINED_EARNINGS', converter.convertAll(retainedEarnings, snapshotDate)],
      [OPENING_BALANCES_CODE, converter.convertAll(openings, snapshotDate)],
    ]);

    const nodesById = new Map<string, BalanceAccountNode>();
    for (const account of accounts) {
      nodesById.set(account.id, {
        id: account.id,
        code: account.code,
        name: account.name,
        nameEn: account.nameEn,
        nameKk: account.nameKk,
        accountType: account.accountType,
        isEditable: account.isEditable,
        isAutoComputed: account.isAutoComputed,
        isExpandable: account.isExpandable,
        amount: 0,
        children: [],
        position: account.position,
      });
    }

    // Money that was there before the books start is equity too: without this line the accounts'
    // opening balances and the banks' closing balances would sit in assets and in no equity line.
    const equitySection = accounts.find(account => account.code === 'EQUITY_SECTION');
    const equityNode = equitySection ? nodesById.get(equitySection.id) : undefined;
    if (equityNode) {
      equityNode.children.push({
        id: OPENING_BALANCES_CODE,
        code: OPENING_BALANCES_CODE,
        name: 'Начальные остатки',
        nameEn: 'Opening balances',
        nameKk: 'Бастапқы қалдықтар',
        accountType: BalanceAccountType.EQUITY,
        isEditable: false,
        isAutoComputed: true,
        isExpandable: false,
        amount: 0,
        children: [],
        position: 3,
      });
    }

    const roots: BalanceAccountNode[] = [];
    for (const account of accounts) {
      const node = nodesById.get(account.id);
      if (!node) {
        continue;
      }

      if (account.parentId && nodesById.has(account.parentId)) {
        nodesById.get(account.parentId)?.children.push(node);
      } else {
        roots.push(node);
      }
    }

    const computeAmount = (node: BalanceAccountNode): number => {
      const childrenTotal =
        node.children.length > 0
          ? node.children
              .sort((a, b) => a.position - b.position)
              .reduce((acc, child) => acc + computeAmount(child), 0)
          : 0;

      let amount = childrenTotal;

      if (node.children.length === 0) {
        if (node.isAutoComputed) {
          amount = autoAmountsByCode.get(node.code) ?? 0;
        } else {
          const snapshot = snapshotsMap.get(node.id);
          amount = snapshot
            ? converter.convert(
                this.toNumber(snapshot.amount),
                snapshotCurrency(snapshot),
                snapshotDate,
              )
            : 0;
        }
      }

      node.amount = this.round(amount);
      return node.amount;
    };

    for (const root of roots) {
      computeAmount(root);
    }

    const sortedRoots = roots.sort((a, b) => a.position - b.position);
    const assets = sortedRoots.filter(section => section.accountType === BalanceAccountType.ASSET);
    const liabilities = sortedRoots.filter(
      section =>
        section.accountType === BalanceAccountType.LIABILITY ||
        section.accountType === BalanceAccountType.EQUITY,
    );

    this.localizeTree(assets, locale);
    this.localizeTree(liabilities, locale);

    const assetsTotal = this.round(assets.reduce((acc, section) => acc + section.amount, 0));
    const liabilitiesTotal = this.round(
      liabilities.reduce((acc, section) => acc + section.amount, 0),
    );
    const difference = this.round(assetsTotal - liabilitiesTotal);

    return {
      date: snapshotDate,
      currency,
      assets: {
        total: assetsTotal,
        sections: assets,
      },
      liabilities: {
        total: liabilitiesTotal,
        sections: liabilities,
      },
      difference,
      isBalanced: Math.abs(difference) < 0.01,
      missingRates: [...new Set([...converter.missing, ...leftOutRates])].sort(),
      // A household still filed under the accounting chart can be moved onto
      // the one written in its own words; the page offers it, nothing forces it.
      personalLayoutAvailable:
        profile === 'home' &&
        accounts.some(account => ACCOUNTING_ONLY_SECTIONS.includes(account.code)),
      profile,
    };
  }

  private async getWorkspaceProfile(workspaceId: string): Promise<WorkspaceProfile> {
    const workspace = await this.workspaceRepository.findOne({
      where: { id: workspaceId },
      select: { id: true, settings: true },
    });
    return readWorkspaceProfile(workspace);
  }

  async getAccountsTree(workspaceId: string, date?: string, locale?: string) {
    const sheet = await this.getBalanceSheet(workspaceId, date, locale);

    return {
      assets: sheet.assets.sections,
      liabilities: sheet.liabilities.sections,
      date: sheet.date,
    };
  }

  /**
   * Writes one value for one day. `userId` is null when nothing but a schedule
   * is behind it, and the audit says system rather than naming someone who
   * was not there.
   */
  async updateSnapshot(userId: string | null, workspaceId: string, dto: UpdateBalanceSnapshotBody) {
    const snapshotDate = this.resolveDate(dto.date ?? undefined);
    const account = await this.balanceAccountRepository.findOne({
      where: {
        id: dto.accountId,
        workspaceId,
      },
    });

    if (!account) {
      throw new NotFoundException(appError('BALANCE_ACCOUNT_NOT_FOUND'));
    }

    if (!account.isEditable) {
      throw new BadRequestException(appError('BALANCE_LINE_AUTO_CALCULATED'));
    }

    const amount = this.round(dto.amount);
    const currency = dto.currency || (await this.getWorkspaceCurrency(workspaceId));

    const existingSnapshot = await this.balanceSnapshotRepository.findOne({
      where: {
        workspaceId,
        accountId: account.id,
        snapshotDate,
      },
    });

    const beforeAmount = existingSnapshot ? this.toNumber(existingSnapshot.amount) : null;

    if (existingSnapshot) {
      existingSnapshot.amount = amount;
      existingSnapshot.currency = currency;
      existingSnapshot.createdBy = userId;
      await this.balanceSnapshotRepository.save(existingSnapshot);
    } else {
      const created = this.balanceSnapshotRepository.create({
        workspaceId,
        accountId: account.id,
        snapshotDate,
        amount,
        currency,
        createdBy: userId,
      });
      await this.balanceSnapshotRepository.save(created);
    }

    await this.auditService.createEvent({
      workspaceId,
      actorType: userId ? ActorType.USER : ActorType.SYSTEM,
      actorId: userId,
      entityType: EntityType.WORKSPACE,
      entityId: workspaceId,
      action: AuditAction.UPDATE,
      meta: {
        kind: 'balance_snapshot',
        accountId: account.id,
        accountCode: account.code,
        snapshotDate,
      },
      diff: {
        before: beforeAmount === null ? null : { amount: beforeAmount },
        after: { amount },
      },
    });

    return {
      accountId: account.id,
      snapshotDate,
      amount,
      currency,
    };
  }

  async exportBalanceSheet(
    workspaceId: string,
    dto: ExportBalanceQuery,
    locale?: string,
  ): Promise<{
    fileName: string;
    contentType: string;
    buffer: Buffer;
  }> {
    const effectiveLocale = dto.locale || locale;
    const balanceSheet = await this.getBalanceSheet(workspaceId, dto.date, effectiveLocale);
    const dateKey = balanceSheet.date;

    if (dto.format === BalanceExportFormat.PDF) {
      const buffer = await exportBalanceAsPdf(balanceSheet, effectiveLocale);
      return {
        fileName: `balance-sheet-${dateKey}.pdf`,
        contentType: 'application/pdf',
        buffer,
      };
    }

    const buffer = await exportBalanceAsExcel(balanceSheet, effectiveLocale);
    return {
      fileName: `balance-sheet-${dateKey}.xlsx`,
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer,
    };
  }
}
