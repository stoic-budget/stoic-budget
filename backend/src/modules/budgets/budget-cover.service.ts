import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { assertFound } from '../../common/utils/assert-found.util';
import { roundToScale } from '../../common/utils/money.util';
import { clockDate } from '../../common/utils/workspace-clock.util';
import type { CoverBudgetBody } from '../../contracts';
import { Budget, type BudgetPeriodMove } from '../../entities/budget.entity';
import { clampToWindow, localDay } from './budget-period.util';
import { BudgetsService } from './budgets.service';

/**
 * Moves money between two budgets for the period we are in, without touching
 * either limit: the move is kept on both budgets (see `limitAt`), so next
 * period starts from the normal limits.
 */
@Injectable()
export class BudgetCoverService {
  constructor(
    @InjectRepository(Budget) private readonly budgets: Repository<Budget>,
    private readonly budgetsService: BudgetsService,
  ) {}

  async cover(workspaceId: string, toId: string, body: CoverBudgetBody): Promise<void> {
    if (toId === body.fromBudgetId)
      throw new BadRequestException(appError('BUDGET_COVER_MISMATCH'));
    if (!(body.amount > 0)) throw new BadRequestException(appError('BUDGET_COVER_MISMATCH'));
    const day = await clockDate(this.budgets, workspaceId);
    await this.budgets.manager.transaction(async manager => {
      // Locked in id order, so two covers over the same pair cannot wait on each other.
      const rows = await manager.find(Budget, {
        where: { workspaceId, id: In([toId, body.fromBudgetId]) },
        order: { id: 'ASC' },
        lock: { mode: 'pessimistic_write' },
      });
      const to = rows.find(row => row.id === toId);
      const from = rows.find(row => row.id === body.fromBudgetId);
      assertFound(to, 'Budget');
      assertFound(from, 'Budget');
      const toRange = await this.budgetsService.periodRange(to, day);
      const fromRange = await this.budgetsService.periodRange(from, day);
      const sameSpan =
        to.periodType === from.periodType &&
        to.currency.toUpperCase() === from.currency.toUpperCase() &&
        localDay(toRange.end) === localDay(fromRange.end) &&
        clampToWindow(toRange, to) !== null &&
        clampToWindow(fromRange, from) !== null;
      if (!sameSpan) throw new BadRequestException(appError('BUDGET_COVER_MISMATCH'));
      // In the budgets' own digits, fils for KWD, as their spent and available are (#2126).
      const amount = roundToScale(body.amount, to.currency);
      if (amount <= 0) throw new BadRequestException(appError('BUDGET_COVER_MISMATCH'));

      // What the source still has: read after the lock, so a cover that just committed counts.
      const source = await this.budgetsService.findOne(from.id, workspaceId);
      const room = roundToScale(
        Math.max(0, (source.availableAmount ?? 0) - (source.spentAmount ?? 0)),
        from.currency,
      );
      if (amount > room) {
        throw new BadRequestException(appError('BUDGET_COVER_NO_ROOM', { room }));
      }

      const end = localDay(toRange.end);
      const id = randomUUID();
      for (const [row, peer, signed] of [
        [to, from, amount],
        [from, to, -amount],
      ] as const) {
        const moves: BudgetPeriodMove[] = [
          ...(row.periodMoves ?? []),
          { id, end, amount: signed, peerId: peer.id },
        ];
        await manager.update(Budget, { id: row.id, workspaceId }, { periodMoves: moves });
      }
    });
  }

  /** Takes the move back from both budgets. */
  async undo(workspaceId: string, budgetId: string, moveId: string): Promise<void> {
    await this.budgets.manager.transaction(async manager => {
      const own = await manager.findOne(Budget, { where: { id: budgetId, workspaceId } });
      assertFound(own, 'Budget');
      const move = (own.periodMoves ?? []).find(item => item.id === moveId);
      assertFound(move, 'Budget move');
      const rows = await manager.find(Budget, {
        where: { workspaceId, id: In([budgetId, move.peerId]) },
        order: { id: 'ASC' },
        lock: { mode: 'pessimistic_write' },
      });
      for (const row of rows) {
        const moves = (row.periodMoves ?? []).filter(item => item.id !== moveId);
        await manager.update(Budget, { id: row.id, workspaceId }, { periodMoves: moves });
      }
    });
  }

  /**
   * Takes back every move of the budget from the budgets on the other side, so
   * none keeps a half of a move that is gone: before it is deleted, or its
   * currency or window changes (the stored period or amount no longer fits).
   */
  async release(workspaceId: string, budgetId: string): Promise<void> {
    const own = await this.budgets.findOne({ where: { id: budgetId, workspaceId } });
    const moves = own?.periodMoves ?? [];
    if (moves.length === 0) return;
    const gone = new Set(moves.map(move => move.id));
    await this.budgets.manager.transaction(async manager => {
      const rows = await manager.find(Budget, {
        where: { workspaceId, id: In([budgetId, ...moves.map(move => move.peerId)]) },
        order: { id: 'ASC' },
        lock: { mode: 'pessimistic_write' },
      });
      for (const row of rows) {
        const kept = (row.periodMoves ?? []).filter(move => !gone.has(move.id));
        await manager.update(Budget, { id: row.id, workspaceId }, { periodMoves: kept });
      }
    });
  }

  /** `release`, but only when the update changes the budget's currency or window. */
  async releaseIfChanged(
    workspaceId: string,
    budgetId: string,
    update: { currency?: string | null; startsOn?: string | null; endsOn?: string | null },
  ): Promise<void> {
    const budget = await this.budgets.findOne({ where: { id: budgetId, workspaceId } });
    if (!budget) return;
    const differs = (next: string | null | undefined, now: string | null) =>
      next !== undefined && (next ?? null) !== now;
    const currencyChanged =
      Boolean(update.currency) && update.currency?.toUpperCase() !== budget.currency.toUpperCase();
    if (
      currencyChanged ||
      differs(update.startsOn, budget.startsOn) ||
      differs(update.endsOn, budget.endsOn)
    ) {
      await this.release(workspaceId, budgetId);
    }
  }
}
