import { roundToScale } from '../../common/utils/money.util';
import type { TopLeaderboard } from '../../contracts';
import { addDays, daysBetween } from '../../contracts/money/day';

type Row = TopLeaderboard['rows'][number];
type Totals = NonNullable<TopLeaderboard['totals']>;
type Comparison = NonNullable<TopLeaderboard['comparison']>;
export type SourceChannel = Row['sourceChannel'];

/** A counted row, converted into the workspace currency (a refund negative), ready to be grouped. */
export interface LeaderboardEntry {
  label: string;
  color: string | null;
  icon: string | null;
  /** The channel of the table row it is filed under. */
  sourceChannel: SourceChannel;
  /** The row's own channel, when it is filed under another row's (a repayment under its expense). */
  ownChannel?: SourceChannel;
  /** The document the row belongs to: a statement counts once however many rows it has. */
  documentId: string;
  day: string;
  amount: number;
  /** What the row holds in its own currency, as stored (a refund negative): the drill-down shows it. */
  id: string;
  faceAmount: number;
  currency: string;
  /** A receipt documents the row (attached to it, or its scan created the row's statement). */
  documented: boolean;
}

/** Statement kinds the table has always read as a receipt (a scan, a spreadsheet, a PDF). */
const RECEIPT_FILE_TYPES = new Set(['pdf', 'image', 'jpg', 'jpeg', 'png', 'csv', 'xlsx']);

type ParsedAs = { detectedBy?: unknown; importPreview?: { attachments?: unknown } } | null;

/** A statement `POST /statements/manual-expense` made for a row the person typed. */
export function isTypedIn(parsingDetails: object | null | undefined): boolean {
  return (parsingDetails as ParsedAs | undefined)?.detectedBy === 'manual-expense';
}

/**
 * Wallet-synced rows are crypto and a typed row with no file attached is manual; the rest is read
 * from the kind of file the statement was.
 */
export function sourceChannelOf(row: {
  cryptoWalletId: string | null;
  fileType: string | null;
  parsingDetails?: object | null;
}): SourceChannel {
  if (row.cryptoWalletId) return 'crypto';
  const details = row.parsingDetails as ParsedAs | undefined;
  // The typed row's own CSV is a placeholder, not a document someone uploaded.
  if (isTypedIn(details) && !details?.importPreview?.attachments) return 'manual';
  return RECEIPT_FILE_TYPES.has((row.fileType ?? '').toLowerCase()) ? 'receipt' : 'bank';
}

/** The id of a table row: the same label in the same channel is one row, whatever its case. */
export function rowIdOf(entry: Pick<LeaderboardEntry, 'label' | 'sourceChannel'>): string {
  return `${entry.sourceChannel}:${entry.label.toLowerCase()}`;
}

/** The earlier window of the same length that ends the day before `from`. */
export function previousRange(from: string, to: string): { from: string; to: string } {
  const length = daysBetween(from, to) + 1;
  const end = addDays(from, -1);
  return { from: addDays(end, -(length - 1)), to: end };
}

/**
 * The table rows and totals of converted entries. Each entry is already rounded on its own, so a
 * sum is the same however the rows were grouped; only the float tail of the addition is rounded.
 * `byDocument` counts a statement once however many rows it has (the Top spenders table).
 * `once` are the underlying rows when `entries` repeats one under several rows (the Top tags
 * table): the totals count those once each, the table rows sum their own entries.
 */
export function summarize(
  entries: LeaderboardEntry[],
  currency: string,
  byDocument: boolean,
  once: LeaderboardEntry[] = entries,
): { rows: Row[]; totals: Totals } {
  const groups = new Map<string, { row: Row; sum: number; seen: Set<string>; entries: number }>();
  for (const entry of entries) {
    const id = rowIdOf(entry);
    const group = groups.get(id) ?? {
      row: {
        id,
        label: entry.label,
        color: entry.color,
        icon: entry.icon,
        sourceChannel: entry.sourceChannel,
        count: 0,
        total: 0,
        average: 0,
        lastDate: entry.day,
      },
      sum: 0,
      seen: new Set<string>(),
      entries: 0,
    };
    group.sum += entry.amount;
    group.entries += 1;
    group.seen.add(entry.documentId);
    group.row.color ??= entry.color;
    group.row.icon ??= entry.icon;
    if (entry.day > group.row.lastDate) group.row.lastDate = entry.day;
    groups.set(id, group);
  }
  const rows = [...groups.values()]
    .map(({ row, sum, seen, entries: size }) => {
      const count = byDocument ? seen.size : size;
      const total = roundToScale(sum, currency);
      return { ...row, count, total, average: roundToScale(total / count, currency) };
    })
    .sort((a, b) => b.total - a.total);
  const total = roundToScale(
    once.reduce((sum, entry) => sum + entry.amount, 0),
    currency,
  );
  const operations = byDocument ? new Set(once.map(entry => entry.documentId)).size : once.length;
  // The part of the total a receipt documents, from the same rows at the same rates.
  const receiptTotal = roundToScale(
    once.reduce((sum, entry) => sum + (entry.documented ? entry.amount : 0), 0),
    currency,
  );
  return { rows, totals: { total, statementTotal: total, receiptTotal, operations } };
}

function delta(current: number, previous: number, currency: string, money: boolean) {
  const change = money ? roundToScale(current - previous, currency) : current - previous;
  const trend: Comparison['total']['trend'] = change > 0 ? 'up' : change < 0 ? 'down' : 'flat';
  // Against the size of the earlier period: a negative base (only refunds) does not flip the sign.
  const percentage =
    previous === 0
      ? current === 0
        ? 0
        : 100
      : Number(((change / Math.abs(previous)) * 100).toFixed(1)); // not money: a percentage change
  return { delta: change, percentage, trend };
}

/** The change since the earlier period, every money figure rounded to the currency. */
export function compareTotals(current: Totals, previous: Totals, currency: string): Comparison {
  return {
    total: delta(current.total, previous.total, currency, true),
    statementTotal: delta(current.statementTotal, previous.statementTotal, currency, true),
    receiptTotal: delta(current.receiptTotal, previous.receiptTotal, currency, true),
    operations: delta(current.operations, previous.operations, currency, false),
  };
}

/** One tag as the viewer may read it. */
export interface TagName {
  id: string;
  name: string;
}

/**
 * The entries again, once per tag their row carries, labelled with the tag's name (a tag has no
 * colour or icon here). An untagged row drops out, a row with two tags is in both, and `once` are
 * the rows that were kept, each once. A link to a tag with no name is skipped.
 */
export function expandByTag(
  entries: LeaderboardEntry[],
  links: ReadonlyArray<{ transactionId: string; tagId: string }>,
  tags: readonly TagName[],
): { entries: LeaderboardEntry[]; once: LeaderboardEntry[] } {
  const nameOf = new Map(tags.map(tag => [tag.id, tag.name]));
  const tagIdsOf = new Map<string, Set<string>>();
  for (const link of links) {
    if (!nameOf.has(link.tagId)) continue;
    const ids = tagIdsOf.get(link.transactionId) ?? new Set<string>();
    ids.add(link.tagId);
    tagIdsOf.set(link.transactionId, ids);
  }
  const once = entries.filter(entry => tagIdsOf.has(entry.id));
  const expanded = once.flatMap(entry =>
    [...(tagIdsOf.get(entry.id) ?? [])].map(tagId => ({
      ...entry,
      label: (nameOf.get(tagId) ?? '').trim() || 'Unknown',
      color: null,
      icon: null,
    })),
  );
  return { entries: expanded, once };
}
