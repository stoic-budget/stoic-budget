import type { ImapFlow } from 'imapflow';
import type { EntityManager, Repository } from 'typeorm';
import { type Integration, IntegrationProvider } from '../../entities/integration.entity';
import { OpenProtocolSettings } from '../../entities/open-protocol-settings.entity';

/** Failed messages one sync tries again, on top of its new ones. */
const RETRIES_PER_SYNC = 10;

/** How far a mailbox was read: the last UID taken, valid while UIDVALIDITY stays (#679). */
interface ImapCursor {
  uidValidity: string;
  lastUid: number;
  /** UIDs behind `lastUid` that failed and are still to be taken. */
  retry?: number[];
}

const cursorOf = (settings: OpenProtocolSettings | null): ImapCursor | null => {
  const cursor = settings?.config?.imapCursor as Partial<ImapCursor> | undefined;
  return typeof cursor?.uidValidity === 'string' && typeof cursor.lastUid === 'number'
    ? { uidValidity: cursor.uidValidity, lastUid: cursor.lastUid, retry: cursor.retry ?? [] }
    : null;
};

/**
 * The UIDs one sync takes: a few that failed before, then the next ones after
 * the stored cursor, oldest first, so every message is reached in turn; on the
 * first sync, or after the server renumbered the mailbox (a new UIDVALIDITY),
 * the newest ones.
 */
export function imapBatch(
  searched: unknown,
  settings: OpenProtocolSettings | null,
  uidValidity: bigint | number | string | undefined,
  limit = Number(process.env.IMAP_SYNC_LIMIT ?? 50),
): number[] {
  const uids = (Array.isArray(searched) ? (searched as number[]) : []).sort((a, b) => a - b);
  const cursor = cursorOf(settings);
  if (cursor && cursor.uidValidity === String(uidValidity)) {
    const retried = (cursor.retry ?? []).filter(uid => uids.includes(uid));
    return [
      ...retried.slice(0, RETRIES_PER_SYNC),
      ...uids.filter(uid => uid > cursor.lastUid).slice(0, limit),
    ];
  }
  return uids.slice(-limit);
}

/**
 * The cursor after a batch. A message that failed (a parse or database error)
 * goes on the retry list, so it neither gets lost nor holds back the mail after
 * it. A batch where nothing worked (a dropped connection) moves nothing, and
 * only turns the retry list so that every entry gets its turn.
 */
function cursorAfter(
  previous: ImapCursor | null,
  uidValidity: string,
  batch: number[],
  failed: Set<number>,
): ImapCursor | null {
  const same = previous?.uidValidity === uidValidity ? previous : null;
  const waiting = same?.retry ?? [];
  const tried = new Set(batch);
  const untried = waiting.slice(RETRIES_PER_SYNC);
  if (batch.every(uid => failed.has(uid))) {
    const turned = [
      ...untried,
      ...waiting.slice(0, RETRIES_PER_SYNC).filter(uid => tried.has(uid)),
    ];
    return same && turned.length > 0 ? { ...same, retry: turned } : null;
  }
  const retry = [...untried, ...batch.filter(uid => failed.has(uid))];
  return {
    uidValidity,
    lastUid: Math.max(same?.lastUid ?? 0, ...batch),
    ...(retry.length > 0 ? { retry } : {}),
  };
}

/**
 * Stores the cursor, merged into the config and only while it still names the
 * same host and mailbox: settings saved meanwhile are not overwritten with the
 * copy read at the start.
 */
async function saveImapCursor(
  manager: EntityManager,
  settings: OpenProtocolSettings | null,
  uidValidity: bigint | number | string | undefined,
  batch: number[],
  failed: Set<number>,
): Promise<void> {
  if (!settings || batch.length === 0 || uidValidity === undefined) {
    return;
  }
  const imapCursor = cursorAfter(cursorOf(settings), String(uidValidity), batch, failed);
  if (!imapCursor) {
    return;
  }
  await manager.query(
    `UPDATE open_protocol_settings SET config = config || jsonb_build_object('imapCursor', $1::jsonb)
      WHERE id = $2 AND config->>'host' IS NOT DISTINCT FROM $3 AND config->>'mailbox' IS NOT DISTINCT FROM $4`,
    [
      JSON.stringify(imapCursor),
      settings.id,
      settings.config?.host ?? null,
      settings.config?.mailbox ?? null,
    ],
  );
}

/**
 * The cursor a settings save keeps: the same host and mailbox go on from
 * where they were; another host or mailbox starts afresh.
 */
export function keptImapCursor(
  settings: OpenProtocolSettings | null,
  next: { host: string; mailbox: string },
): { imapCursor?: unknown } {
  const config = settings?.config ?? {};
  return config.host === next.host && config.mailbox === next.mailbox && config.imapCursor
    ? { imapCursor: config.imapCursor }
    : {};
}

/**
 * Opens the mailbox and picks this sync's UIDs; `remember` stores how far it
 * got once they are processed. A mailbox set from the environment has no
 * settings row and so no cursor: it reads the newest messages each time.
 */
export async function openImapBatch(
  client: ImapFlow,
  { mailbox }: { mailbox: string },
  integrations: Repository<Integration>,
  workspaceId: string,
): Promise<{ batch: number[]; failed: (uid: number) => void; remember: () => Promise<void> }> {
  const manager = integrations.manager;
  const { uidValidity } = await client.mailboxOpen(mailbox);
  const settings = await manager.getRepository(OpenProtocolSettings).findOne({
    where: { integration: { workspaceId, provider: IntegrationProvider.IMAP } },
  });
  const batch = imapBatch(await client.search({}, { uid: true }), settings, uidValidity);
  const failed = new Set<number>();
  return {
    batch,
    failed: uid => failed.add(uid),
    remember: () => saveImapCursor(manager, settings, uidValidity, batch, failed),
  };
}
