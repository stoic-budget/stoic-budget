import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { toMinor } from '../../common/utils/money.util';
import { resolveUploadsDir } from '../../common/utils/uploads.util';
import {
  SMS_BATCH_LIMIT,
  type SmsSkipReason,
  type SmsTransactionCreated,
  type SmsTransactions,
} from '../../contracts';
import { Category, Wallet, WorkspaceMember } from '../../entities';
import { ActorType, AuditAction, EntityType, Severity } from '../../entities/audit-event.entity';
import { Statement } from '../../entities/statement.entity';
import { Transaction } from '../../entities/transaction.entity';
import type { User } from '../../entities/user.entity';
import { AuditService } from '../audit/audit.service';
import { ClassificationService } from '../classification/services/classification.service';
import { transactionCreatedEvent } from '../notifications/events/notification-events';
import { splitSmsBatch } from '../parsing/helpers/bank-sms.helper';
import { accountFields } from '../parsing/helpers/statement-account.helper';
import { partyOf } from '../tax/assignment-party';
import { TaxAssignmentService } from '../tax/tax-assignment.service';
import { bankRowFor, SMS_COPY } from '../transactions/helpers/sms-copies';
import { WorkspaceCurrencyService } from '../workspaces/workspace-currency.service';
import { bookingOf, type SmsChannel, smsFile, smsHash, smsRow, smsStatement } from './sms-booking';
import { ensureCanEditStatements } from './statement-access';

type AccountChoice = Pick<
  Wallet,
  'id' | 'name' | 'accountNumber' | 'currency' | 'isActive' | 'ownerMemberId'
>;
type Created = Omit<SmsTransactionCreated, 'index'>;
type Skipped = { reason: SmsSkipReason; transactionId?: string };

export interface CreateFromSms {
  user: User;
  workspaceId: string;
  text: string;
  /** Every message goes to this account; without it each finds its own by the card's last digits. */
  walletId?: string | null;
  channel: SmsChannel;
  /** When the messages arrived: their date when they print none. */
  received?: Date;
}

/**
 * Bank text messages into rows: each message one unconfirmed row in Review,
 * filed by the workspace's rules and the payee's history like a statement
 * row, on the account its card's last digits name. A message seen before is
 * not booked twice; a one-time code is neither booked nor kept.
 */
@Injectable()
export class SmsTransactionService {
  private readonly logger = new Logger(SmsTransactionService.name);

  constructor(
    @InjectRepository(Statement)
    private readonly statementRepository: Repository<Statement>,
    @InjectRepository(Wallet)
    private readonly walletRepository: Repository<Wallet>,
    @InjectRepository(Category)
    private readonly categoryRepository: Repository<Category>,
    @InjectRepository(WorkspaceMember)
    private readonly workspaceMemberRepository: Repository<WorkspaceMember>,
    private readonly classificationService: ClassificationService,
    private readonly taxAssignmentService: TaxAssignmentService,
    private readonly workspaceCurrency: WorkspaceCurrencyService,
    private readonly auditService: AuditService,
    private readonly eventEmitter?: EventEmitter2,
  ) {}

  async create(params: CreateFromSms): Promise<SmsTransactions> {
    const { user, workspaceId } = params;
    await ensureCanEditStatements(this.workspaceMemberRepository, user.id, workspaceId);
    const wallets: AccountChoice[] = await this.walletRepository.find({
      where: { workspaceId },
      select: {
        id: true,
        name: true,
        accountNumber: true,
        currency: true,
        isActive: true,
        ownerMemberId: true,
      },
    });
    const chosen = params.walletId ? wallets.find(wallet => wallet.id === params.walletId) : null;
    if (params.walletId && !chosen) {
      throw new NotFoundException(appError('WALLET_NOT_FOUND'));
    }
    const workspaceCurrency = await this.workspaceCurrency.resolve(workspaceId);

    const result: SmsTransactions = { created: [], skipped: [] };
    for (const [index, message] of splitSmsBatch(params.text).entries()) {
      const outcome =
        index >= SMS_BATCH_LIMIT
          ? ({ reason: 'too_many' } as const)
          : await this.bookOne(message, params, { wallets, chosen, workspaceCurrency });
      if ('reason' in outcome) {
        result.skipped.push({ index, ...outcome });
      } else {
        result.created.push({ index, ...outcome });
      }
    }
    // Counts only: a message carries a balance and a card's digits.
    this.logger.log(
      `[SMS] ${params.channel}: ${result.created.length} booked, ${result.skipped.length} skipped`,
    );
    return result;
  }

  private async bookOne(
    message: string,
    params: CreateFromSms,
    context: {
      wallets: AccountChoice[];
      chosen: AccountChoice | null | undefined;
      workspaceCurrency: string;
    },
  ): Promise<Created | Skipped> {
    const { user, workspaceId, channel } = params;
    const booking = bookingOf(message, {
      channel,
      received: params.received ?? new Date(),
      accounts: context.wallets,
      chosen: context.chosen,
      workspaceCurrency: context.workspaceCurrency,
    });
    if ('reason' in booking) {
      return booking;
    }
    const wallet = context.wallets.find(item => item.id === booking.walletId) ?? null;
    const { currency, direction } = booking.sms;

    const hash = smsHash(workspaceId, message, booking.sms.date);
    const earlier = await this.bookedBefore(hash, workspaceId);
    if (earlier) {
      return { reason: 'duplicate', transactionId: earlier };
    }

    const transactions = this.statementRepository.manager.getRepository(Transaction);
    const row = transactions.create(smsRow(booking, workspaceId));
    const classification = await this.classificationService.classifyTransaction(row, user.id);
    Object.assign(row, classification, accountFields(wallet, classification));
    Object.assign(
      row,
      await this.taxAssignmentService.resolve({
        workspaceId,
        transactionDate: row.transactionDate,
        amountMinor: toMinor(booking.sms.amount),
        categoryId: row.categoryId ?? null,
        transactionType: row.transactionType,
        ...partyOf(row),
      }),
    );

    const data = smsFile(booking);
    const file = {
      name: `sms-${booking.sms.date}.csv`,
      path: path.join(resolveUploadsDir(), `${randomUUID()}.csv`),
      data,
      hash,
    };
    await fs.promises.writeFile(file.path, data);

    const saved = await this.statementRepository.manager
      .transaction(async manager => {
        await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
          `sms:${hash}`,
        ]);
        const raced = await this.bookedBefore(hash, workspaceId, manager.getRepository(Statement));
        if (raced) {
          return { duplicateOf: raced };
        }
        // The bank's row came first (a statement or a sync): the message's row is its copy.
        const bankRow = await bankRowFor(manager, workspaceId, row);
        if (bankRow) {
          Object.assign(row, {
            isDuplicate: true,
            duplicateOfId: bankRow,
            duplicateMatchType: SMS_COPY,
          });
        }
        const statement = await manager
          .getRepository(Statement)
          .save(
            manager
              .getRepository(Statement)
              .create(smsStatement(booking, file, { userId: user.id, workspaceId })),
          );
        row.statementId = statement.id;
        const transaction = await manager.getRepository(Transaction).save(row);
        return { statement, transaction };
      })
      .catch(async (error: unknown) => {
        await fs.promises.rm(file.path, { force: true });
        throw error;
      });
    if ('duplicateOf' in saved) {
      await fs.promises.rm(file.path, { force: true });
      return { reason: 'duplicate', transactionId: saved.duplicateOf };
    }
    await this.afterBooking(saved.statement, saved.transaction, data, params);

    return {
      statementId: saved.statement.id,
      transactionId: saved.transaction.id,
      amount: booking.sms.amount,
      currency,
      direction,
      date: booking.sms.date,
      merchant: booking.sms.merchant,
      repeatsBankRow: saved.transaction.isDuplicate,
      walletId: saved.transaction.walletId ?? null,
      walletName:
        context.wallets.find(item => item.id === saved.transaction.walletId)?.name ?? null,
      categoryName: await this.categoryName(saved.transaction.categoryId, workspaceId),
    };
  }

  /**
   * The row booked from the same message, its document in the trash too:
   * booking it again and then restoring the trashed one would count it twice.
   * Undo deletes the document for good, so the message can be booked again.
   */
  private async bookedBefore(
    hash: string,
    workspaceId: string,
    statements: Repository<Statement> = this.statementRepository,
  ): Promise<string | null> {
    const statement = await statements.findOne({
      where: { workspaceId, fileHash: hash },
      select: { id: true },
    });
    if (!statement) {
      return null;
    }
    const row = await statements.manager.getRepository(Transaction).findOne({
      where: { workspaceId, statementId: statement.id },
      select: { id: true },
    });
    return row?.id ?? null;
  }

  private async categoryName(categoryId: string | null | undefined, workspaceId: string) {
    if (!categoryId) {
      return null;
    }
    const category = await this.categoryRepository.findOne({
      where: { id: categoryId, workspaceId },
      select: { name: true },
    });
    return category?.name ?? null;
  }

  /** The file kept with the statement, the audit trail and the event, after the commit. */
  private async afterBooking(
    statement: Statement,
    transaction: Transaction,
    data: Buffer,
    { user, workspaceId, channel }: CreateFromSms,
  ): Promise<void> {
    try {
      await this.statementRepository.update(statement.id, { fileData: data });
    } catch (error) {
      this.logger.warn(
        `[SMS] Failed to keep the statement file in DB: ${(error as Error)?.message}`,
      );
    }
    await this.auditService.createEvent({
      workspaceId,
      actorType: ActorType.USER,
      actorId: user.id,
      actorLabel: user.email || user.name || 'User',
      entityType: EntityType.STATEMENT,
      entityId: statement.id,
      action: AuditAction.IMPORT,
      diff: { before: null, after: statement },
      // Not the message: it carries a balance and a card's digits.
      meta: { source: 'sms', channel, amount: transaction.amount, currency: transaction.currency },
      severity: Severity.INFO,
      isUndoable: false,
    });
    this.eventEmitter?.emit('transaction.created', transactionCreatedEvent(transaction, 'sms'));
  }
}
