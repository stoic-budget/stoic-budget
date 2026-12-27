import { Injectable, Logger, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';
import { hasPermissions } from '../../common/authz/request-permissions';
import { Permission } from '../../common/enums/permissions.enum';
import { formatMoney } from '../../common/utils/format-money.util';
import { redactPrivateRows } from '../../common/utils/transaction-privacy.util';
import { readingLocale } from '../../common/workspaces/reading-locale';
import {
  NotificationDigestMode,
  NotificationPreference,
} from '../../entities/notification-preference.entity';
import { Transaction } from '../../entities/transaction.entity';
import { User } from '../../entities/user.entity';
import { WorkspaceMember } from '../../entities/workspace-member.entity';
import type { ImportCommittedEvent } from '../notifications/events/notification-events';
import { getLocalHour, isWithinQuietHours } from '../notifications/quiet-hours.util';
import { DuplicateDecision } from '../review-inbox/dto/review-inbox.dto';
import { resolveDuplicate } from '../review-inbox/resolve-duplicate';
import { reviewDuplicatesQuery } from '../review-inbox/review-queue.queries';
import { TelegramService } from './telegram.service';
import { callBotApi, type TelegramButtonHandler } from './telegram-bot-api';
import { renderTelegramMessage, type TelegramMessageKey } from './telegram-translations';
import type { TelegramCallbackQuery } from './telegram-update.schema';

/** Questions one import may send; the rest wait in Review behind one line. */
export const MAX_DUPLICATE_QUESTIONS = 5;
/** At or above this a match is sure (the bank's own reference, a near-identical row): nobody is asked. */
const SURE = 0.95;
const ANSWER = /^dup:(y|n):([0-9a-f-]{36})$/;
/** What the keyboard becomes once answered: one button that only acknowledges. */
const SETTLED = 'dup:done';

/**
 * Asks in Telegram about the doubtful duplicates an import flagged: "looks like
 * this row, same payment? Yes / No", so nobody has to open Review for it. Only
 * the person who uploaded the statement is asked, and only while their chat is
 * linked to that workspace. The rows wait in Review either way.
 */
@Injectable()
export class TelegramDuplicateQuestionsService implements OnModuleInit {
  private readonly logger = new Logger(TelegramDuplicateQuestionsService.name);

  constructor(
    @InjectRepository(Transaction) private readonly transactions: Repository<Transaction>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(WorkspaceMember) private readonly members: Repository<WorkspaceMember>,
    @InjectRepository(NotificationPreference)
    private readonly preferences: Repository<NotificationPreference>,
    private readonly telegram: TelegramService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit(): void {
    this.telegram.onButton('dup', (query, chatId, resolveSender, ack) =>
      this.answer(query, chatId, resolveSender, ack),
    );
  }

  @OnEvent('import.committed')
  async onImportCommitted(event: ImportCommittedEvent & { source?: string }): Promise<void> {
    // A previewed import was looked at in the app already; an uploaded or synced one was not.
    if (event.source !== 'statement' || !event.statementId || !event.actorId) return;
    try {
      await this.ask(event.workspaceId, event.statementId, event.actorId);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Duplicate questions for ${event.statementId} not sent: ${message}`);
    }
  }

  /** Sends the questions for one statement; returns how many went out. */
  async ask(workspaceId: string, statementId: string, userId: string): Promise<number> {
    const user = await this.users.findOneBy({ id: userId });
    const chatId = user?.telegramChatId;
    if (!(user && chatId) || user.telegramWorkspaceId !== workspaceId) return 0;
    const member = await this.members.findOneBy({ workspaceId, userId });
    const allowed =
      member &&
      hasPermissions([Permission.TRANSACTION_EDIT], {
        user,
        workspaceRole: member.role,
        workspaceMemberPermissions: member.permissions,
      });
    if (!allowed || (await this.isQuiet(user))) return 0;

    const [rows, total] = await reviewDuplicatesQuery(this.transactions, workspaceId)
      .andWhere('t.statementId = :statementId', { statementId })
      .andWhere('t.duplicateOfId IS NOT NULL')
      .andWhere("(t.duplicateConfidence < :sure OR t.duplicateMatchType = 'manual_entry')", {
        sure: SURE,
      })
      .orderBy('t.transactionDate', 'ASC')
      .addOrderBy('t.id', 'ASC')
      .take(MAX_DUPLICATE_QUESTIONS)
      .getManyAndCount();
    if (rows.length === 0) return 0;

    const originalIds = rows.map(row => row.duplicateOfId).filter(Boolean) as string[];
    const originals = originalIds.length
      ? await this.transactions.findBy({ id: In(originalIds), workspaceId })
      : [];
    // Someone else's private row is shown the way the app shows it to this member.
    redactPrivateRows([...rows, ...originals], member.id);
    const byId = new Map(originals.map(row => [row.id, row]));
    const locale = readingLocale(member.locale, user);

    let sent = 0;
    for (const row of rows) {
      const original = row.duplicateOfId ? byId.get(row.duplicateOfId) : undefined;
      if (!original) continue;
      await this.telegram.sendMessage(chatId, this.question(locale, row, original), user, {
        inline_keyboard: [
          [
            {
              text: renderTelegramMessage(locale, 'dup_yes_button'),
              callback_data: `dup:y:${row.id}`,
            },
          ],
          [
            {
              text: renderTelegramMessage(locale, 'dup_no_button'),
              callback_data: `dup:n:${row.id}`,
            },
          ],
        ],
      });
      sent += 1;
    }
    if (total > rows.length) {
      const base = (
        this.config.get<string>('FRONTEND_URL') ||
        this.config.get<string>('APP_URL') ||
        ''
      )
        .trim()
        .replace(/\/+$/, '');
      const url = base ? `${base}/review?kind=duplicate` : '';
      await this.telegram.sendMessage(
        chatId,
        renderTelegramMessage(locale, 'dup_more', { count: total - rows.length, url }).trim(),
        user,
      );
    }
    return sent;
  }

  /**
   * A Yes / No tap. The sender is checked like any other button (linked chat,
   * the workspace it is linked to, permission to edit rows) and the row is
   * looked up in that workspace only. A second tap, or a row settled in the app
   * meanwhile, changes nothing.
   */
  async answer(
    query: TelegramCallbackQuery,
    chatId: string,
    resolveSender: Parameters<TelegramButtonHandler>[2],
    ack: (text?: string) => Promise<void>,
  ): Promise<void> {
    const match = ANSWER.exec(query.data ?? '');
    if (!match) return ack();
    const sender = await resolveSender(Permission.TRANSACTION_EDIT);
    if (!sender) return ack();
    const { user, workspaceId, locale } = sender;
    const [, choice, id] = match;
    const reply = (key: TelegramMessageKey) => renderTelegramMessage(locale, key);

    const row = await this.transactions.findOneBy({ id, workspaceId });
    if (!row) return ack(reply('dup_failed'));
    // Settled in the app, by the other button, or a redelivered tap: the keyboard keeps its answer.
    if (!row.isDuplicate || row.isVerified) return ack(reply('dup_already'));
    const decision = choice === 'y' ? DuplicateDecision.CONFIRM : DuplicateDecision.KEEP;
    try {
      await resolveDuplicate(this.transactions, workspaceId, id, decision);
    } catch (error) {
      // The other button won the race for the same row.
      if (error instanceof NotFoundException) return ack(reply('dup_already'));
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Telegram duplicate answer failed for ${id}: ${message}`);
      return ack(reply('dup_failed'));
    }
    const done = reply(decision === DuplicateDecision.CONFIRM ? 'dup_marked' : 'dup_kept');
    await ack(done);
    await this.settle(user, chatId, query, done);
  }

  /** Swaps the Yes / No buttons for the answer, so the chat shows what was decided. */
  private async settle(
    user: User,
    chatId: string,
    query: TelegramCallbackQuery,
    text: string,
  ): Promise<void> {
    const messageId = query.message?.message_id;
    const { botToken } = await this.telegram.resolveBot(user);
    if (!(botToken && messageId)) return;
    await callBotApi(
      botToken,
      'editMessageReplyMarkup',
      {
        chat_id: chatId,
        message_id: messageId,
        reply_markup: { inline_keyboard: [[{ text, callback_data: SETTLED }]] },
      },
      this.logger,
    );
  }

  private question(locale: string, row: Transaction, original: Transaction): string {
    const line = (tx: Transaction) => {
      const amount = Math.abs(Number(tx.amount) || Number(tx.debit) || Number(tx.credit) || 0);
      const date = String(tx.transactionDate).slice(0, 10);
      return `${date} · ${tx.counterpartyName || '—'} · ${formatMoney(amount, locale)} ${tx.currency}`;
    };
    const confidence = row.duplicateConfidence === null ? null : Number(row.duplicateConfidence);
    return confidence === null
      ? renderTelegramMessage(locale, 'dup_question_typed', {
          row: line(row),
          original: line(original),
        })
      : renderTelegramMessage(locale, 'dup_question', {
          row: line(row),
          original: line(original),
          confidence: Math.round(confidence * 100),
        });
  }

  /** Quiet hours, or a digest instead of instant messages: the rows simply wait in Review. */
  private async isQuiet(user: User): Promise<boolean> {
    const preference = await this.preferences.findOneBy({ userId: user.id });
    if (!preference) return false;
    if (preference.digestMode && preference.digestMode !== NotificationDigestMode.INSTANT) {
      return true;
    }
    return isWithinQuietHours(
      getLocalHour(new Date(), user.timeZone),
      preference.quietHoursStart,
      preference.quietHoursEnd,
    );
  }
}
