import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';
import {
  flowAmountSql,
  netFlowAmountSql,
  onlyFlows,
  spendingSideSql,
} from '../../../common/utils/counted-transactions.util';
import { currencyCodeOrDefault } from '../../../common/utils/currency.util';
import { roundToScale } from '../../../common/utils/money.util';
import { applyOwnerFilter, type OwnerFilter } from '../../../common/utils/transaction-owner.util';
import { PRIVATE_PLACEHOLDER } from '../../../common/utils/transaction-privacy.util';
import { loadWorkspaceTimeZone, todayInZone } from '../../../common/utils/workspace-time-zone.util';
import type { TransactionsOverview } from '../../../contracts';
import { Transaction } from '../../../entities/transaction.entity';
import { Wallet } from '../../../entities/wallet.entity';
import { Workspace } from '../../../entities/workspace.entity';
import { daySql, loadDayConverter } from '../../exchange-rates/day-converter';
import { ExchangeRatesService } from '../../exchange-rates/exchange-rates.service';
import { PayPeriodService } from '../../pay-period/pay-period.service';
import { runningBalances } from '../../wallets/wallet-ledger';
import { countByMonth, openMonth, overviewMonths } from './overview-months';

/** Slice keys the page names itself: a row with no category, or with no wallet. */
export const UNCATEGORIZED_SLICE = '__uncategorized__';
export const NO_ACCOUNT_SLICE = '__no_account__';

/** The other leg's wallet of a transfer; a self-paired investment row has none. */
const PAIR_WALLET_SQL = `(SELECT pair.wallet_id FROM transactions pair
  WHERE pair.workspace_id = transaction.workspace_id
    AND pair.transfer_pair_id = transaction.transfer_pair_id
    AND pair.id <> transaction.id
  LIMIT 1)`;

interface FlowGroup {
  type: 'income' | 'expense';
  transfer: boolean;
  categoryId: string | null;
  categoryName: string | null;
  walletId: string | null;
  pairWalletId: string | null;
  party: string | null;
  currency: string;
  day: string;
  /** An expense or a refund: the side the categories pie shows. */
  spending: boolean;
  total: string;
  net: string;
}

interface Filters {
  dateFrom?: Date;
  dateTo?: Date;
  convertTo?: string;
  owner: OwnerFilter;
}

/**
 * The All transactions page beyond the list itself: the three pies, the
 * month counts beside the table and each row's running wallet balance.
 *
 * Who is on each side of a row: an expense leaves its wallet for the
 * counterparty, income arrives from the counterparty into its wallet, and a
 * transfer's counterparty is the other leg's wallet.
 */
@Injectable()
export class TransactionsOverviewService {
  constructor(
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    @InjectRepository(Wallet)
    private readonly walletRepository: Repository<Wallet>,
    private readonly exchangeRatesService: ExchangeRatesService,
    @InjectRepository(Workspace)
    private readonly workspaceRepository: Repository<Workspace>,
    @Optional() private readonly payPeriods?: PayPeriodService,
  ) {}

  async getOverview(
    workspaceId: string,
    filters: Filters,
    viewerMemberId: string | null,
  ): Promise<TransactionsOverview> {
    // No display currency asked for: the workspace's own.
    const currency = filters.convertTo
      ? currencyCodeOrDefault(filters.convertTo)
      : currencyCodeOrDefault(await this.exchangeRatesService.workspaceCurrency(workspaceId));
    const timeZone = await loadWorkspaceTimeZone(this.workspaceRepository, workspaceId);
    const [groups, months] = await Promise.all([
      this.flowGroups(workspaceId, filters, viewerMemberId),
      this.monthCounts(workspaceId, filters, timeZone),
    ]);
    const walletNames = await this.walletNames(
      workspaceId,
      groups.flatMap(group => [group.walletId, group.pairWalletId]),
    );
    // Each day at its own rate, as the rows' converted amounts in the list; no rate, left out.
    const convert = await loadDayConverter(
      this.exchangeRatesService,
      currency,
      groups,
      workspaceId,
      timeZone,
    );

    const categories = new Slices(currency);
    const sources = new Slices(currency);
    const destinations = new Slices(currency);
    let income = 0;
    for (const group of groups) {
      // Both legs of a transfer are one movement: the outgoing leg tells it.
      if (group.transfer && group.type === 'income') {
        continue;
      }
      const value = convert(group.total, group.currency, group.day);
      // The categories pie is spending (a refund taking its share off); income has its own total.
      if (!group.transfer && group.spending) {
        const net = convert(group.net, group.currency, group.day);
        categories.add(group.categoryId ?? UNCATEGORIZED_SLICE, group.categoryName ?? '', net);
      } else if (!group.transfer) {
        income += value;
      }
      const own = walletSide(group.walletId, walletNames);
      const other =
        group.transfer && group.pairWalletId
          ? walletSide(group.pairWalletId, walletNames)
          : partySide(group.party);
      const [from, to] = group.type === 'expense' ? [own, other] : [other, own];
      sources.add(from.key, from.name, value);
      destinations.add(to.key, to.name, value);
    }

    return {
      currency,
      missing: convert.missingFrom,
      // No rate, no slices: ones summed without the unrated rows would read as the whole.
      categories: convert.missingFrom.length > 0 ? [] : categories.list(),
      income: convert.missingFrom.length > 0 ? null : roundToScale(income, currency),
      netRefunds: convert.missingFrom.length > 0 ? [] : categories.list(-1),
      sources: convert.missingFrom.length > 0 ? [] : sources.list(),
      destinations: convert.missingFrom.length > 0 ? [] : destinations.list(),
      months,
    };
  }

  /**
   * Adds each row's wallet balance right after it and a transfer's other
   * wallet (see `runningBalances`).
   */
  async withLedger<T extends Transaction>(
    workspaceId: string,
    rows: T[],
  ): Promise<
    Array<
      T & { runningBalance: string | null; transferPairWallet: { id: string; name: string } | null }
    >
  > {
    const walletIds = [...new Set(rows.map(row => row.walletId).filter(isPresent))];
    const balances =
      walletIds.length > 0
        ? await runningBalances(
            this.transactionRepository,
            this.exchangeRatesService,
            workspaceId,
            walletIds,
            rows.map(row => row.id),
          )
        : new Map<string, string>();

    const pairIds = rows.map(row => row.transferPairId).filter(isPresent);
    const pairLegs =
      pairIds.length > 0
        ? await this.transactionRepository.find({
            where: { workspaceId, transferPairId: In(pairIds) },
            select: {
              id: true,
              transferPairId: true,
              walletId: true,
            },
          })
        : [];
    const walletNames = await this.walletNames(
      workspaceId,
      pairLegs.map(leg => leg.walletId),
    );

    return rows.map(row => {
      const pair = pairLegs.find(
        leg => leg.transferPairId === row.transferPairId && leg.id !== row.id,
      );
      const pairName = pair?.walletId ? walletNames.get(pair.walletId) : undefined;
      return Object.assign(row, {
        runningBalance: balances.get(row.id) ?? null,
        transferPairWallet:
          pair?.walletId && pairName ? { id: pair.walletId, name: pairName } : null,
      });
    });
  }

  private flowGroups(
    workspaceId: string,
    filters: Filters,
    viewerMemberId: string | null,
  ): Promise<FlowGroup[]> {
    const query = this.transactionRepository
      .createQueryBuilder('transaction')
      .leftJoin('transaction.category', 'category')
      .select('transaction.transactionType', 'type')
      .addSelect('transaction.transferPairId IS NOT NULL', 'transfer')
      .addSelect('transaction.categoryId', 'categoryId')
      .addSelect('category.name', 'categoryName')
      .addSelect('transaction.walletId', 'walletId')
      .addSelect(PAIR_WALLET_SQL, 'pairWalletId')
      // Someone else's private row keeps its amount, not its merchant.
      .addSelect(
        `CASE WHEN transaction.isPrivate = true AND transaction.ownerMemberId IS DISTINCT FROM :viewer
           THEN :placeholder ELSE transaction.counterpartyName END`,
        'party',
      )
      .addSelect('transaction.currency', 'currency')
      .addSelect(daySql('transaction'), 'day')
      .addSelect(spendingSideSql('transaction'), 'spending')
      // What moved, for the two money-movement pies; net of refunds for the category pie.
      .addSelect(`SUM(${flowAmountSql('transaction')})`, 'total')
      .addSelect(`SUM(${netFlowAmountSql('transaction')})`, 'net')
      .where('transaction.workspaceId = :workspaceId', { workspaceId })
      .setParameters({ viewer: viewerMemberId, placeholder: PRIVATE_PLACEHOLDER });
    onlyFlows(query, 'transaction');
    applyOwnerFilter(query, 'transaction', filters.owner);
    this.applyPeriod(query, filters);
    // By position: an output name such as "type" would bind to a joined column first.
    return query.groupBy('1, 2, 3, 4, 5, 6, 7, 8, 9, 10').getRawMany<FlowGroup>();
  }

  /** Rows per month, counted the way the list counts them, for the months beside the list. */
  private async monthCounts(
    workspaceId: string,
    filters: Filters,
    timeZone: string,
  ): Promise<Array<{ month: string; count: number }>> {
    // The list ends at this workspace month, on the workspace's clock, whichever month is open.
    const context = await this.payPeriods?.contextFor(workspaceId);
    const { months, ranges } = overviewMonths(
      context,
      todayInZone(timeZone),
      openMonth(context, filters),
    );
    const query = this.transactionRepository
      .createQueryBuilder('transaction')
      .leftJoin('transaction.statement', 'statement')
      .select(`to_char(transaction.transactionDate, 'YYYY-MM-DD')`, 'day')
      .addSelect('COUNT(*)', 'count')
      .where('transaction.workspaceId = :workspaceId', { workspaceId })
      .andWhere('(transaction.statementId IS NULL OR statement.deletedAt IS NULL)')
      .andWhere(
        `(${ranges
          .map((_, at) => `transaction.transactionDate BETWEEN :first${at} AND :last${at}`)
          .join(' OR ')})`,
        Object.fromEntries(
          ranges.flatMap(({ first, last }, at) => [
            [`first${at}`, first],
            [`last${at}`, last],
          ]),
        ),
      );
    applyOwnerFilter(query, 'transaction', filters.owner);
    // Per day, so each card counts its own workspace month's days.
    const rows = await query.groupBy('1').getRawMany<{ day: string; count: string }>();
    return countByMonth(
      months,
      rows.map(row => ({ day: row.day, count: Number(row.count) })),
    );
  }

  private applyPeriod(
    query: { andWhere(where: string, parameters?: object): unknown },
    filters: Filters,
  ): void {
    if (filters.dateFrom) {
      query.andWhere('transaction.transactionDate >= :dateFrom', { dateFrom: filters.dateFrom });
    }
    if (filters.dateTo) {
      query.andWhere('transaction.transactionDate <= :dateTo', { dateTo: filters.dateTo });
    }
  }

  private async walletNames(
    workspaceId: string,
    ids: Array<string | null>,
  ): Promise<Map<string, string>> {
    const wanted = [...new Set(ids.filter(isPresent))];
    if (wanted.length === 0) {
      return new Map();
    }
    const wallets = await this.walletRepository.find({
      where: { workspaceId, id: In(wanted) },
      select: {
        id: true,
        name: true,
      },
    });
    return new Map(wallets.map(wallet => [wallet.id, wallet.name]));
  }
}

/**
 * Sums by key, largest first; the name of the first row seen for a key wins. `list(-1)` gives
 * the keys that came out below zero instead (a refund larger than the spending), turned positive.
 */
class Slices {
  private readonly byKey = new Map<string, { key: string; name: string; value: number }>();

  /** `currency`: what the slices are in, rounded to its stored scale (the fils of KWD). */
  constructor(private readonly currency: string) {}

  add(key: string, name: string, value: number): void {
    const slice = this.byKey.get(key);
    if (slice) {
      slice.value += value;
    } else {
      this.byKey.set(key, { key, name, value });
    }
  }

  list(sign: 1 | -1 = 1): Array<{ key: string; name: string; value: number }> {
    return [...this.byKey.values()]
      .map(slice => ({ ...slice, value: roundToScale(sign * slice.value, this.currency) }))
      .filter(slice => slice.value > 0)
      .sort((a, b) => b.value - a.value);
  }
}

function walletSide(walletId: string | null, names: Map<string, string>) {
  const name = walletId ? names.get(walletId) : undefined;
  return walletId && name
    ? { key: `wallet:${walletId}`, name }
    : { key: NO_ACCOUNT_SLICE, name: '' };
}

function partySide(party: string | null) {
  const name = party?.trim() ?? '';
  return name ? { key: `party:${name.toLowerCase()}`, name } : { key: NO_ACCOUNT_SLICE, name: '' };
}

function isPresent<T>(value: T | null | undefined): value is T {
  return value !== null && value !== undefined;
}
