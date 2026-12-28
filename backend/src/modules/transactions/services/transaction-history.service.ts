import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, type Repository } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import { canReadPrivate } from '../../../common/utils/transaction-privacy.util';
import type {
  TransactionHistory,
  TransactionHistoryField,
  UpdateTransactionBody,
} from '../../../contracts';
import {
  ActorType,
  AuditAction,
  type AuditEvent,
  EntityType,
} from '../../../entities/audit-event.entity';
import { Category } from '../../../entities/category.entity';
import { Payee } from '../../../entities/payee.entity';
import { Statement, StatementStatus } from '../../../entities/statement.entity';
import { Wallet } from '../../../entities/wallet.entity';
import { WorkspaceMember } from '../../../entities/workspace-member.entity';
import { AuditService } from '../../audit/audit.service';
import { PayeesService } from '../../payees/payees.service';
import { statementHeld } from '../helpers/held-statement';
import { withRowUndoLock } from '../helpers/row-undo-lock';
import { tagSetIds } from '../helpers/tag-set-restore';
import { TransactionsService } from '../transactions.service';
import {
  asSnapshot,
  changesOf,
  FIELDS,
  kindOf,
  type RawChange,
  undoableEvents,
} from './transaction-history-changes';
import { TransactionTagHistoryService } from './transaction-tag-history.service';

type Entry = TransactionHistory['entries'][number];

/**
 * A transaction's history in words: which fields changed, from what to what,
 * by whom, read from the audit log of that row. "Put back" restores the fields
 * of one change, through the ordinary update, so it is audited like any edit.
 */

/** A statement held for a check (#1770). */
const HELD = StatementStatus.NEEDS_REVIEW;
@Injectable()
export class TransactionHistoryService {
  constructor(
    private readonly auditService: AuditService,
    private readonly transactionsService: TransactionsService,
    private readonly payeesService: PayeesService,
    @InjectRepository(Category) private readonly categoryRepository: Repository<Category>,
    @InjectRepository(Payee) private readonly payeeRepository: Repository<Payee>,
    @InjectRepository(Wallet) private readonly walletRepository: Repository<Wallet>,
    @InjectRepository(WorkspaceMember)
    private readonly memberRepository: Repository<WorkspaceMember>,
    @InjectRepository(Statement) private readonly statementRepository: Repository<Statement>,
    private readonly tagHistory: TransactionTagHistoryService,
    private readonly dataSource: DataSource,
  ) {}

  async history(
    workspaceId: string,
    userId: string,
    transactionId: string,
    viewerMemberId: string | null,
  ): Promise<TransactionHistory> {
    const transaction = await this.transactionsService.findOne(transactionId, workspaceId);
    const statement = transaction.statementId
      ? await this.statementRepository.findOne({
          where: { id: transaction.statementId, workspaceId },
          select: { id: true, fileName: true, status: true },
        })
      : null;
    // Someone else's private row: what it was, and so how it changed, is theirs.
    const events = canReadPrivate(transaction, viewerMemberId)
      ? await this.auditService.findEventsByEntity(
          EntityType.TRANSACTION,
          transactionId,
          workspaceId,
        )
      : [];

    // Unfiltered for undoableEvents(): a hand edit of the tags shows no change but still counts.
    const all = this.itemsOf(events);
    const raw = all.filter(
      item => item.kind !== null && (item.kind !== 'changed' || item.changes.length > 0),
    );
    const tags = await this.tagHistory.tagKey(transactionId);
    const undoable = undoableEvents(all, transaction, tags, statement?.status === HELD);
    const names = await this.namesFor(
      workspaceId,
      raw.flatMap(item => item.changes),
      raw.map(item => item.event),
      viewerMemberId,
    );

    const entries: Entry[] = raw.map(({ event, kind, changes }) => ({
      id: event.id,
      at: event.createdAt.toISOString(),
      kind: kind as Entry['kind'],
      actor: this.actorOf(event, userId, names.users),
      changes: changes.map(change => ({
        field: change.field,
        before: names.show(change.field, change.before),
        after: names.show(change.field, change.after),
      })),
      parts: typeof event.meta?.partCount === 'number' ? event.meta.partCount : null,
      canUndo: undoable.has(event.id),
    }));

    return {
      origin: {
        at: transaction.createdAt.toISOString(),
        statementName: statement?.fileName ?? null,
      },
      currency: transaction.currency ?? '',
      entries,
    };
  }

  /** Puts back the fields one change wrote, if none of them has changed since. */
  async undo(
    workspaceId: string,
    userId: string,
    transactionId: string,
    eventId: string,
    viewerMemberId: string | null,
  ): Promise<TransactionHistory> {
    // The same lock as the activity log's undo: one edit is not put back twice.
    await withRowUndoLock(this.dataSource, transactionId, () =>
      this.putBack(workspaceId, userId, transactionId, eventId, viewerMemberId),
    );
    return this.history(workspaceId, userId, transactionId, viewerMemberId);
  }

  private async putBack(
    workspaceId: string,
    userId: string,
    transactionId: string,
    eventId: string,
    viewerMemberId: string | null,
  ): Promise<void> {
    const transaction = await this.transactionsService.findOne(transactionId, workspaceId);
    const events = canReadPrivate(transaction, viewerMemberId)
      ? await this.auditService.findEventsByEntity(
          EntityType.TRANSACTION,
          transactionId,
          workspaceId,
        )
      : [];
    const raw = this.itemsOf(events);
    const target = raw.find(item => item.event.id === eventId);
    const tags = await this.tagHistory.tagKey(transactionId);
    const held = await statementHeld(this.dataSource.manager, workspaceId, transaction.statementId);
    if (!(target && undoableEvents(raw, transaction, tags, held).has(eventId))) {
      throw new ConflictException(appError('TRANSACTION_CHANGE_NOT_UNDOABLE'));
    }
    const { changes } = target;
    const tagChange = changes.find(change => change.field === 'tags');
    if (tagChange) {
      await this.tagHistory.undo(workspaceId, userId, transactionId, tagChange);
    }

    const before = asSnapshot(asSnapshot(target.event.diff)?.before) ?? {};
    const payee = changes.find(change => change.field === 'payee');
    if (payee) {
      await this.payeesService.setTransactionPayee(workspaceId, userId, transactionId, {
        payeeId: before.payeeId as string,
      });
    }
    const body: Record<string, unknown> = {};
    for (const change of changes) {
      const spec = FIELDS.find(item => item.field === change.field);
      if (spec?.undo) {
        body[spec.undo] =
          change.field === 'date' ? change.before : ((before[spec.key] as unknown) ?? null);
      }
    }
    if (Object.keys(body).length > 0) {
      await this.transactionsService.update(
        transactionId,
        workspaceId,
        userId,
        body as UpdateTransactionBody,
        null,
        viewerMemberId,
      );
    }
  }

  private itemsOf(events: AuditEvent[]) {
    return events.map(event => ({ event, kind: kindOf(event), changes: changesOf(event) }));
  }

  private actorOf(event: AuditEvent, userId: string, users: Map<string, string>): Entry['actor'] {
    if (event.action === AuditAction.APPLY_RULE) {
      const rule = event.meta?.ruleName;
      return { kind: 'rule', name: typeof rule === 'string' ? rule : null };
    }
    if (event.actorType !== ActorType.USER || !event.actorId) {
      return { kind: 'system', name: null };
    }
    if (event.actorId === userId) {
      return { kind: 'you', name: null };
    }
    return { kind: 'member', name: users.get(event.actorId) ?? event.actorLabel ?? null };
  }

  /** Names for the ids the changes hold, and for the members who made them; all in this workspace. */
  private async namesFor(
    workspaceId: string,
    changes: RawChange[],
    events: AuditEvent[],
    viewerMemberId: string | null,
  ) {
    const ids = (field: TransactionHistoryField) => [
      ...new Set(
        changes
          .filter(change => change.field === field)
          .flatMap(change => [change.before, change.after])
          .filter((id): id is string => id !== null),
      ),
    ];
    const categoryIds = ids('category');
    const payeeIds = ids('payee');
    const walletIds = ids('account');
    const memberIds = ids('owner');
    const tagIds = [...new Set(ids('tags').flatMap(tagSetIds))];
    const actorIds = [
      ...new Set(events.map(event => event.actorId).filter((id): id is string => Boolean(id))),
    ];

    const [categories, payees, wallets, members, actors, tags] = await Promise.all([
      categoryIds.length
        ? this.categoryRepository.find({ where: { id: In(categoryIds), workspaceId } })
        : [],
      payeeIds.length
        ? this.payeeRepository.find({ where: { id: In(payeeIds), workspaceId } })
        : [],
      walletIds.length
        ? this.walletRepository.find({ where: { id: In(walletIds), workspaceId } })
        : [],
      memberIds.length
        ? this.memberRepository.find({
            where: { id: In(memberIds), workspaceId },
            relations: { user: true },
          })
        : [],
      actorIds.length
        ? this.memberRepository.find({
            where: { userId: In(actorIds), workspaceId },
            relations: { user: true },
          })
        : [],
      this.tagHistory.names(workspaceId, tagIds, viewerMemberId),
    ]);

    const byId = new Map<string, string>([
      ...categories.map(row => [row.id, row.name] as const),
      ...payees.map(row => [row.id, row.name] as const),
      ...wallets.map(row => [row.id, row.name] as const),
      ...members.map(row => [row.id, row.user?.name || row.user?.email || ''] as const),
    ]);
    const refFields = new Set<TransactionHistoryField>(['category', 'payee', 'account', 'owner']);
    return {
      users: new Map(actors.map(row => [row.userId, row.user?.name || row.user?.email || ''])),
      // A name that is gone (a deleted category) reads as nothing rather than an id.
      show: (field: TransactionHistoryField, value: string | null) => {
        if (field === 'tags') {
          // A deleted tag drops out; no tags at all reads as nothing.
          const named = tagSetIds(value).flatMap(id => tags.get(id) ?? []);
          return named.length > 0 ? named.sort().join(', ') : null;
        }
        return value !== null && refFields.has(field) ? (byId.get(value) ?? null) : value;
      },
    };
  }
}
