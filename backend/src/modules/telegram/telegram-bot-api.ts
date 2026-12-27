import type { Logger } from '@nestjs/common';
import { attemptWithRetry } from '../../common/effect/attempt-with-retry';
import type { Permission } from '../../common/enums/permissions.enum';
import type { User } from '../../entities/user.entity';
import type { TelegramCallbackQuery } from './telegram-update.schema';

/** A linked sender allowed to act, with the language they read its workspace in. */
export interface TelegramSender {
  user: User;
  workspaceId: string;
  locale: string;
}

/**
 * Answers a button tap. `resolveSender` checks the tapping chat is linked and
 * may do `permission` in its workspace (and tells the chat when not); `ack`
 * closes the tap, with a short toast when given text.
 */
export type TelegramButtonHandler = (
  query: TelegramCallbackQuery,
  chatId: string,
  resolveSender: (permission: Permission) => Promise<TelegramSender | null>,
  ack: (text?: string) => Promise<void>,
) => Promise<void>;

// Bot API calls besides sendMessage, which has its own configurable timeout.
const API_TIMEOUT_MS = 10_000;

/**
 * One Bot API call whose answer nothing reads (acknowledging a button,
 * swapping a keyboard). Asked once: a failure is logged, never thrown.
 */
export async function callBotApi(
  botToken: string,
  method: 'answerCallbackQuery' | 'editMessageReplyMarkup',
  body: Record<string, unknown>,
  logger: Logger,
): Promise<void> {
  try {
    await attemptWithRetry(
      signal =>
        fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal,
        }),
      {
        timeoutMs: API_TIMEOUT_MS,
        timeoutMessage: 'Telegram request timed out',
        retries: 0,
        baseDelayMs: 0,
        maxDelayMs: 0,
      },
    );
  } catch (error) {
    logger.warn(`${method} failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}
