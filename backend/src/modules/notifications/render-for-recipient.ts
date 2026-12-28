import type { EntityManager } from 'typeorm';
import { readingLocaleIn } from '../../common/workspaces/reading-locale';
import type { User } from '../../entities/user.entity';
import type { NotificationParams } from './notification-params';
import { type NotificationMessageKey, renderNotification } from './notification-translations';

interface RenderedPayload {
  workspaceId?: string | null;
  /** The recipient's language in that workspace when the caller loaded it already. */
  memberLocale?: string | null;
  messageKey: NotificationMessageKey;
  messageParams: NotificationParams;
}

/** Title and message in the language the recipient reads the notification's workspace in (#1780). */
export async function renderForRecipient(
  manager: EntityManager,
  user: User | null,
  payload: RenderedPayload,
): Promise<{ title: string; message: string }> {
  const locale = await readingLocaleIn(manager, user, payload.workspaceId, payload.memberLocale);
  return renderNotification(locale, payload.messageKey, payload.messageParams);
}
