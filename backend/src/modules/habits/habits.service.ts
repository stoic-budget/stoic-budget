import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { netFlowAmountSql, spendingSideSql } from '../../common/utils/counted-transactions.util';
import { clockToday } from '../../common/utils/workspace-clock.util';
import type {
  CreateHabitBody,
  Habit,
  HabitPayeeForgotten,
  RestoreHabitPayeeBody,
  UpdateHabitBody,
} from '../../contracts';
import { HabitPayee } from '../../entities/habit-payee.entity';
import { Tag } from '../../entities/tag.entity';
import { Transaction } from '../../entities/transaction.entity';
import { convertRows, loadDayConverter, wasLeftOut } from '../exchange-rates/day-converter';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { normalizeCurrency } from '../goals/goal-money.util';
import { countedFlowsQuery, perTag } from '../reports/tag-flows.util';
import { forgetHabitPayee, restoreHabitPayee } from '../tags/habit-memory';
import { type TagView, tagView } from '../tags/tag-view';
import { assertTagNameFree } from '../tags/visible-tags';
import { WorkspaceCurrencyService } from '../workspaces/workspace-currency.service';
import { habitOverview, leftOutKey, overviewRange } from './habit-overview.util';

/**
 * A member's habits: private tags of kind `habit` with an icon, counted on the
 * Habits page and the dashboard widget the way the tag page counts. Only the
 * habit's owner reaches it; to anybody else it does not exist.
 */
@Injectable()
export class HabitsService {
  constructor(
    @InjectRepository(Tag) private readonly tagRepository: Repository<Tag>,
    @InjectRepository(Transaction) private readonly transactionRepository: Repository<Transaction>,
    @InjectRepository(HabitPayee) private readonly habitPayeeRepository: Repository<HabitPayee>,
    private readonly exchangeRates: ExchangeRatesService,
    private readonly workspaceCurrency: WorkspaceCurrencyService,
  ) {}

  async list(workspaceId: string, viewer: string | null, month?: string): Promise<Habit[]> {
    if (!viewer) {
      return [];
    }
    const habits = await this.tagRepository.find({
      where: { workspaceId, kind: 'habit', ownerMemberId: viewer },
      order: { name: 'ASC' },
    });
    if (habits.length === 0) {
      return [];
    }
    const today = await clockToday(this.tagRepository, workspaceId);
    const shown = month ?? today.slice(0, 7);
    const { from, to } = overviewRange(shown);
    const ids = habits.map(habit => habit.id);
    const spending = () =>
      perTag(countedFlowsQuery(this.transactionRepository, workspaceId, viewer))
        .andWhere('tp.tag_id IN (:...ids)', { ids })
        .andWhere(spendingSideSql('t'))
        .andWhere('t.transaction_date <= :to', { to });

    const [raw, last, remembered, target] = await Promise.all([
      spending()
        .andWhere('t.transaction_date >= :from', { from })
        .select('tp.tag_id', 'tagId')
        .addSelect(`to_char(t.transaction_date, 'YYYY-MM-DD')`, 'day')
        .addSelect('t.currency', 'currency')
        // Rows sharing an amount are a bucket: each converts at its day's rate, then they add.
        .addSelect(netFlowAmountSql('t'), 'amount')
        .addSelect('COUNT(*)', 'count')
        .groupBy('1')
        .addGroupBy('2')
        .addGroupBy('3')
        .addGroupBy('4')
        .getRawMany<{
          tagId: string;
          day: string;
          currency: string | null;
          amount: string;
          count: string;
        }>(),
      // The last purchase: a refund lowers the month but buys nothing.
      spending()
        .andWhere(`t.transaction_type = 'expense'`)
        .select('tp.tag_id', 'tagId')
        .addSelect(`to_char(MAX(t.transaction_date), 'YYYY-MM-DD')`, 'day')
        .groupBy('1')
        .getRawMany<{ tagId: string; day: string }>(),
      this.habitPayeeRepository.find({
        where: { workspaceId, tagId: In(ids) },
        relations: { payee: true },
        order: { createdAt: 'ASC' },
      }),
      this.workspaceCurrency.resolve(workspaceId),
    ]);

    const currency = normalizeCurrency(target);
    const convert = await loadDayConverter(
      this.exchangeRates,
      currency,
      raw.map(row => ({ currency: normalizeCurrency(row.currency ?? currency), day: row.day })),
      workspaceId,
    );
    const payees = new Map<string, Array<{ id: string; name: string }>>();
    for (const link of remembered) {
      const list = payees.get(link.tagId) ?? [];
      list.push({ id: link.payeeId, name: link.payee?.name ?? '' });
      payees.set(link.tagId, list);
    }
    // A row whose own day had no rate is left out of its month, which is then unknown.
    const leftOut = new Set<string>();
    const gaps = new Map<string, Map<string, string>>();
    const rows = raw.flatMap(row => {
      const own = normalizeCurrency(row.currency ?? currency);
      const amount = convertRows(convert, { ...row, currency: own }, currency);
      if (wasLeftOut(convert, { amount: row.amount, currency: own }, amount)) {
        leftOut.add(leftOutKey(row.tagId, row.day));
        const byCurrency = gaps.get(row.tagId) ?? new Map<string, string>();
        const seen = byCurrency.get(own);
        if (seen === undefined || row.day < seen) byCurrency.set(own, row.day);
        gaps.set(row.tagId, byCurrency);
        return [];
      }
      return [{ tagId: row.tagId, day: row.day, amount }];
    });
    return habitOverview({
      habits: habits.map(habit => ({ id: habit.id, name: habit.name, icon: habit.icon })),
      rows,
      leftOut,
      gaps,
      lastDates: new Map(last.map(row => [row.tagId, row.day])),
      payees,
      month: shown,
      today,
      currency,
    });
  }

  async create(
    workspaceId: string,
    viewer: string | null,
    body: CreateHabitBody,
  ): Promise<TagView> {
    if (!viewer) {
      throw new BadRequestException(appError('TAG_PRIVATE_NEEDS_MEMBER'));
    }
    const name = this.requireName(body.name);
    await assertTagNameFree(this.tagRepository, workspaceId, viewer, name);
    const habit = this.tagRepository.create({
      workspaceId,
      name,
      icon: body.icon ?? null,
      kind: 'habit',
      ownerMemberId: viewer,
      color: null,
      description: null,
      tagDate: null,
    });
    return tagView(await this.tagRepository.save(habit));
  }

  async update(
    workspaceId: string,
    viewer: string | null,
    id: string,
    body: UpdateHabitBody,
  ): Promise<TagView> {
    const habit = await this.requireHabit(workspaceId, viewer, id);
    if (body.name != null) {
      const name = this.requireName(body.name);
      await assertTagNameFree(this.tagRepository, workspaceId, viewer, name, habit);
      habit.name = name;
    }
    if (body.icon !== undefined) {
      habit.icon = body.icon ?? null;
    }
    return tagView(await this.tagRepository.save(habit));
  }

  /** The habit, its links and its remembered payees go; the rows stay. */
  async remove(workspaceId: string, viewer: string | null, id: string): Promise<void> {
    const habit = await this.requireHabit(workspaceId, viewer, id);
    await this.tagRepository.delete({ id: habit.id, workspaceId });
  }

  /** "Not this payee": see forgetHabitPayee. */
  async forgetPayee(
    workspaceId: string,
    viewer: string | null,
    id: string,
    payeeId: string,
  ): Promise<HabitPayeeForgotten> {
    const habit = await this.requireHabit(workspaceId, viewer, id);
    return this.tagRepository.manager.transaction(manager =>
      forgetHabitPayee(manager, workspaceId, habit.id, payeeId),
    );
  }

  /** Undo of `forgetPayee`, with the lists it answered. */
  async restorePayee(
    workspaceId: string,
    viewer: string | null,
    id: string,
    body: RestoreHabitPayeeBody,
  ): Promise<void> {
    const habit = await this.requireHabit(workspaceId, viewer, id);
    await this.tagRepository.manager.transaction(manager =>
      restoreHabitPayee(
        manager,
        workspaceId,
        habit.id,
        body.payeeId,
        body.transactionIds,
        body.receiptIds,
      ),
    );
  }

  /** The viewer's own habit; anybody else's, or a plain tag, is "not found". */
  private async requireHabit(workspaceId: string, viewer: string | null, id: string): Promise<Tag> {
    const habit = viewer
      ? await this.tagRepository.findOne({
          where: { id, workspaceId, kind: 'habit', ownerMemberId: viewer },
        })
      : null;
    if (!habit) {
      throw new NotFoundException(appError('STORAGE_TAG_NOT_FOUND'));
    }
    return habit;
  }

  private requireName(name: string): string {
    const trimmed = name.trim();
    if (!trimmed) {
      throw new BadRequestException(appError('TAG_NAME_REQUIRED'));
    }
    return trimmed;
  }
}
