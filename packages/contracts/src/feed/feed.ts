import * as Schema from 'effect/Schema';
import { Timestamp, type Wire } from '../common/wire';

const Page = { total: Schema.Number, limit: Schema.Number, offset: Schema.Number };

export const NotificationItem = Schema.Struct({
  id: Schema.String,
  recipientId: Schema.String,
  workspaceId: Schema.NullOr(Schema.String),
  type: Schema.String,
  category: Schema.String,
  severity: Schema.Literals(['info', 'warn', 'error']),
  title: Schema.String,
  message: Schema.String,
  isRead: Schema.Boolean,
  actorId: Schema.NullOr(Schema.String),
  actorName: Schema.NullOr(Schema.String),
  entityType: Schema.NullOr(Schema.String),
  entityId: Schema.NullOr(Schema.String),
  meta: Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown)),
  createdAt: Timestamp,
});
export type NotificationItem = Wire<typeof NotificationItem>;

/** `GET /notifications`. */
export const NotificationList = Schema.Struct({ items: Schema.Array(NotificationItem), ...Page });
export type NotificationList = Wire<typeof NotificationList>;

/** `GET /notifications/unread-count`. */
export const UnreadCount = Schema.Struct({ count: Schema.Number });
export type UnreadCount = Wire<typeof UnreadCount>;

export const InsightSeverity = Schema.Literals(['info', 'warn', 'critical']);
export type InsightSeverity = Wire<typeof InsightSeverity>;

/** An insight, with `title`/`message` already in the requested language. */
export const Insight = Schema.Struct({
  id: Schema.String,
  type: Schema.String,
  category: Schema.String,
  severity: InsightSeverity,
  title: Schema.String,
  message: Schema.String,
  messageKey: Schema.NullOr(Schema.String),
  messageParams: Schema.NullOr(
    Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Number])),
  ),
  data: Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown)),
  createdAt: Timestamp,
});
export type Insight = Wire<typeof Insight>;

/** `GET /insights`. */
export const InsightList = Schema.Struct({ items: Schema.Array(Insight), ...Page });
export type InsightList = Wire<typeof InsightList>;

/** `GET /review-inbox/counts`: what waits in Review, per kind. */
export const ReviewInboxCounts = Schema.Struct({
  transaction: Schema.Number,
  receipt: Schema.Number,
  duplicate: Schema.Number,
  subscription: Schema.Number,
  total: Schema.Number,
});
export type ReviewInboxCounts = Wire<typeof ReviewInboxCounts>;

/** `GET /insights/daily-quote`: today's Stoic quote, picked for a pending insight when there is one. */
export const DailyQuote = Schema.Struct({
  date: Schema.String,
  quote: Schema.Struct({
    id: Schema.String,
    text: Schema.String,
    author: Schema.String,
    source: Schema.String,
    sourceUrl: Schema.String,
  }),
  theme: Schema.NullOr(Schema.String),
  reason: Schema.NullOr(
    Schema.Struct({ insightId: Schema.String, type: Schema.String, title: Schema.String }),
  ),
  /** The reader's thumb on this quote: 1 up, -1 down, null none. */
  vote: Schema.NullOr(Schema.Literals([1, -1])),
});
export type DailyQuote = Wire<typeof DailyQuote>;

/** `PUT /insights/daily-quote/:quoteId/vote`: the thumb now stored on that quote. */
export const QuoteVote = Schema.Struct({ vote: Schema.NullOr(Schema.Literals([1, -1])) });
export type QuoteVote = Wire<typeof QuoteVote>;

/**
 * `POST /review-inbox/transactions/approve`: `held` counts the rows left waiting because their
 * statement is held for a check ("Confirm discrepancy" on its page comes first), and
 * `heldStatements` names those statements: the id for a link to its page, and the file, or
 * null when another member keeps the file name private (the statement still opens).
 * `heldStatementsInTrash` counts those in the trash, which have no page to open until restored.
 */
export const ReviewApproved = Schema.Struct({
  approved: Schema.Number,
  held: Schema.Number,
  heldStatements: Schema.Array(
    Schema.Struct({ id: Schema.String, name: Schema.NullOr(Schema.String) }),
  ),
  heldStatementsInTrash: Schema.Number,
});
export type ReviewApproved = Wire<typeof ReviewApproved>;

/**
 * `POST /review-inbox/statements/:id/approve`: rows left without a category stay in review, and
 * `held` counts the rows of a statement held for a check (balance off or possibly misread),
 * none of which is confirmed.
 */
export const StatementApproved = Schema.Struct({
  approved: Schema.Number,
  uncategorized: Schema.Number,
  held: Schema.Number,
});
export type StatementApproved = Wire<typeof StatementApproved>;
