import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { assertFound } from '../../common/utils/assert-found.util';
import { roundToScale } from '../../common/utils/money.util';
import { readablePrivateSql } from '../../common/utils/transaction-privacy.util';
import type { GoalPurchase, GoalPurchaseCandidates } from '../../contracts';
import { Goal } from '../../entities';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { rateOnDay } from '../exchange-rates/rate-lookup';
import { countedLinkSql } from './counted-contribution';
import { normalizeCurrency, toNumber } from './goal-money.util';

/** How far back from "done" a purchase is looked for, and how far from the target it may be. */
const LOOKBACK_DAYS = 90;
const CLOSEST = 0.5;
const FARTHEST = 1.5;
const SUGGESTIONS = 5;

interface CandidateRow {
  id: string;
  date: string;
  name: string | null;
  amount: string;
  currency: string | null;
}

/** The purchase that finished a goal: what may be it, and what was linked. */
@Injectable()
export class GoalPurchaseService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly exchangeRates: ExchangeRatesService,
  ) {}

  /**
   * Each goal's linked expenses added up, counted as its progress counts them.
   * Another member's private row adds its amount and day, as totals do
   * everywhere, but is never what the answer points at.
   */
  async purchases(
    workspaceId: string,
    goalIds: string[],
    viewerMemberId: string | null,
  ): Promise<Map<string, GoalPurchase>> {
    if (goalIds.length === 0) {
      return new Map();
    }
    const readable = readablePrivateSql('t', '$3');
    const rows: Array<{
      goalId: string;
      amount: string;
      date: string;
      statementId: string | null;
      receiptId: string | null;
    }> = await this.dataSource.query(
      `SELECT c.goal_id AS "goalId", -SUM(c.amount) AS amount,
         to_char(MAX(c.contribution_date), 'YYYY-MM-DD') AS date,
         (array_agg(t.statement_id ORDER BY c.contribution_date DESC, c.created_at DESC)
            FILTER (WHERE ${readable}))[1] AS "statementId",
         (array_agg((SELECT r.id FROM receipts r
              WHERE r.transaction_id = t.id AND r.workspace_id = t.workspace_id LIMIT 1)
            ORDER BY c.contribution_date DESC, c.created_at DESC)
            FILTER (WHERE ${readable}))[1] AS "receiptId"
       FROM goal_contributions c
       JOIN transactions t ON t.id = c.transaction_id AND t.workspace_id = c.workspace_id
      WHERE c.workspace_id = $1 AND c.goal_id = ANY($2::uuid[]) AND c.amount < 0
        AND ${countedLinkSql('c.transaction_id', 'c.workspace_id')}
      GROUP BY c.goal_id`,
      [workspaceId, goalIds, viewerMemberId],
    );
    return new Map(
      rows.map(({ goalId, amount, ...rest }) => [goalId, { ...rest, amount: toNumber(amount) }]),
    );
  }

  /**
   * Recent expenses close to the goal's target, nearest first. Only rows the
   * viewer may read, that count, that are no transfer and count toward no goal
   * yet: linking one that does would move it off that goal.
   */
  async candidates(
    workspaceId: string,
    goalId: string,
    viewerMemberId: string | null,
  ): Promise<GoalPurchaseCandidates> {
    const goal = await this.dataSource
      .getRepository(Goal)
      .findOne({ where: { id: goalId, workspaceId } });
    assertFound(goal, 'Goal');

    const rows: CandidateRow[] = await this.dataSource.query(
      `SELECT t.id, to_char(t.transaction_date, 'YYYY-MM-DD') AS date,
         t.counterparty_name AS name,
         ABS(COALESCE(NULLIF(t.debit, 0), t.amount)) AS amount, t.currency
       FROM transactions t
      WHERE t.workspace_id = $1 AND t.transaction_type = 'expense'
        AND ${readablePrivateSql('t', '$2')}
        AND t.is_duplicate = false AND t.is_pending = false AND t.transfer_pair_id IS NULL
        AND t.loan_interest_of_id IS NULL
        AND (t.crypto_wallet_id IS NULL OR t.counts_as_flow = true)
        AND NOT EXISTS (SELECT 1 FROM statements s WHERE s.id = t.statement_id
              AND (s.deleted_at IS NOT NULL OR s.status IN ('error', 'processing')))
        AND NOT EXISTS (SELECT 1 FROM goal_contributions c
              WHERE c.workspace_id = t.workspace_id AND c.transaction_id = t.id)
        AND t.transaction_date >= $3::timestamp - make_interval(days => ${LOOKBACK_DAYS})
      ORDER BY t.transaction_date DESC
      LIMIT 1000`,
      [workspaceId, viewerMemberId, goal.completedAt ?? new Date()],
    );

    const target = toNumber(goal.targetAmount);
    const to = normalizeCurrency(goal.currency);
    const own = normalizeCurrency(await this.exchangeRates.workspaceCurrency(workspaceId));
    const rates = new Map<string, number | null>();
    const close: Array<{ distance: number; row: CandidateRow; currency: string }> = [];

    for (const row of rows) {
      const currency = normalizeCurrency(row.currency || own);
      const key = `${currency}:${row.date}`;
      if (!rates.has(key)) {
        rates.set(
          key,
          await rateOnDay(this.exchangeRates, currency, to, new Date(row.date), workspaceId),
        );
      }
      const rate = rates.get(key);
      // No rate, no telling how close it is (and the link would be refused).
      if (rate === null || rate === undefined) continue;
      const ratio = (toNumber(row.amount) * rate) / target;
      if (ratio >= CLOSEST && ratio <= FARTHEST) {
        close.push({ distance: Math.abs(ratio - 1), row, currency });
      }
    }

    return close
      .sort((a, b) => a.distance - b.distance)
      .slice(0, SUGGESTIONS)
      .map(({ row, currency }) => ({
        id: row.id,
        date: row.date,
        name: row.name ?? '',
        amount: roundToScale(toNumber(row.amount), currency),
        currency,
      }));
  }

  /** Of these transactions, the ones private to somebody else. */
  async privateToOthers(
    workspaceId: string,
    transactionIds: string[],
    viewerMemberId: string | null,
  ): Promise<Set<string>> {
    if (transactionIds.length === 0) {
      return new Set();
    }
    const rows: Array<{ id: string }> = await this.dataSource.query(
      `SELECT t.id FROM transactions t
        WHERE t.workspace_id = $1 AND t.id = ANY($2::uuid[])
          AND NOT ${readablePrivateSql('t', '$3')}`,
      [workspaceId, transactionIds, viewerMemberId],
    );
    return new Set(rows.map(row => row.id));
  }
}
