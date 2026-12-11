import { HttpException } from '@nestjs/common';
import type { Notification } from '../../entities/notification.entity';

/** Telegram refuses a message longer than this. */
const TELEGRAM_MESSAGE_LIMIT = 4096;

export const digestText = (items: Notification[]): string =>
  items.map(item => `• ${item.title}\n  ${item.message}`).join('\n\n');

export const clipForTelegram = (text: string): string => {
  if (text.length <= TELEGRAM_MESSAGE_LIMIT) return text;
  let end = TELEGRAM_MESSAGE_LIMIT - 1;
  // Never cut between the two halves of an emoji: a lone surrogate is not valid text.
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return `${text.slice(0, end)}…`;
};

/** A digest cut between items into messages Telegram takes, each with the items it carries. */
export function telegramDigest(
  subject: string,
  items: Notification[],
): Array<{ text: string; items: Notification[] }> {
  const messages: Array<{ text: string; items: Notification[] }> = [];
  for (const item of items) {
    const entry = digestText([item]);
    const last = messages.at(-1);
    if (last && last.text.length + 2 + entry.length <= TELEGRAM_MESSAGE_LIMIT) {
      last.text = `${last.text}\n\n${entry}`;
      last.items.push(item);
    } else {
      const text = messages.length === 0 ? `${subject}\n\n${entry}` : entry;
      messages.push({ text: clipForTelegram(text), items: [item] });
    }
  }
  return messages;
}

/** A chat or bot that will not take a message however often it is tried. */
export function isTelegramGone(error: unknown): boolean {
  const reason = error instanceof HttpException ? JSON.stringify(error.getResponse()) : '';
  return /bot was blocked|bot was kicked|user is deactivated|chat not found|TELEGRAM_BOT_NOT_CONFIGURED/i.test(
    reason,
  );
}
