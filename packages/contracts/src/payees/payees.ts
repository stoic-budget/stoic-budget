import * as Schema from 'effect/Schema';
import { DateOnly, MissingRate, type Wire } from '../common/wire';

export const PayeeMode = Schema.Literals(['auto', 'always', 'never']);
export type PayeeMode = Wire<typeof PayeeMode>;

export const PayeeRef = Schema.Struct({ id: Schema.String, name: Schema.String });
export type PayeeRef = Wire<typeof PayeeRef>;

/**
 * The logo someone gave a payee, over any mark found for its name: a stored
 * upload served from the API's /uploads, else the icon of this website.
 */
export const PayeeLogo = Schema.Struct({
  logoUrl: Schema.NullOr(Schema.String),
  /** A bare domain. */
  website: Schema.NullOr(Schema.String),
});
export type PayeeLogo = Wire<typeof PayeeLogo>;

export const Payee = Schema.Struct({
  ...PayeeLogo.fields,
  id: Schema.String,
  name: Schema.String,
  mode: PayeeMode,
  /** The pinned category, when `mode` is `always`. */
  category: Schema.NullOr(PayeeRef),
  /** What a new row of this payee would be filed as now, and why. */
  defaultCategory: Schema.NullOr(
    Schema.Struct({ id: Schema.String, name: Schema.String, source: Schema.String }),
  ),
  /** Seat and VAT number: what decides reverse charge on purchases from this payee. */
  countryCode: Schema.NullOr(Schema.String),
  vatId: Schema.NullOr(Schema.String),
  /** What VIES said about `vatId`; null when not asked or it could not answer. */
  vatIdStatus: Schema.NullOr(Schema.Literals(['valid', 'invalid'])),
  /** The name the number is registered to, when VIES gave one. */
  vatIdName: Schema.NullOr(Schema.String),
  vatIdCheckedAt: Schema.NullOr(Schema.String),
  /** Goods or services, for the line of the VAT return a reverse charge goes on. */
  supplyType: Schema.NullOr(Schema.Literals(['goods', 'services'])),
  transactionCount: Schema.Number,
  lastSeen: Schema.NullOr(Schema.String),
});
export type Payee = Wire<typeof Payee>;

/** `GET /payees`: one page, with the total the pager needs. */
export const PayeesPage = Schema.Struct({
  data: Schema.Array(Payee),
  total: Schema.Number,
  page: Schema.Number,
  limit: Schema.Number,
});
export type PayeesPage = Wire<typeof PayeesPage>;

/** `GET /payees/:id/pending-review`: the payee's rows still waiting for a category. */
export const PayeePendingReview = Schema.Struct({ transactionIds: Schema.Array(Schema.String) });
export type PayeePendingReview = Wire<typeof PayeePendingReview>;

/** `PATCH /payees/:id` and `POST /payees/:id/vat-check`: the payee row as stored. */
export const PayeeRecord = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  mode: PayeeMode,
  categoryId: Schema.NullOr(Schema.String),
  countryCode: Schema.NullOr(Schema.String),
  vatId: Schema.NullOr(Schema.String),
  vatIdStatus: Schema.NullOr(Schema.Literals(['valid', 'invalid'])),
  vatIdName: Schema.NullOr(Schema.String),
  vatIdCheckedAt: Schema.NullOr(Schema.String),
  supplyType: Schema.NullOr(Schema.Literals(['goods', 'services'])),
});
export type PayeeRecord = Wire<typeof PayeeRecord>;

/** `POST /payees/:id/merge`: the payee the others were folded into, and how many there were. */
export const PayeeMerge = Schema.Struct({ payee: PayeeRecord, merged: Schema.Number });
export type PayeeMerge = Wire<typeof PayeeMerge>;

/** One payee on the Payees page: what went to it (or came from it) in the period. */
export const PayeeOverviewRow = Schema.Struct({
  ...PayeeLogo.fields,
  id: Schema.String,
  name: Schema.String,
  mode: PayeeMode,
  /** What a new row of this payee would be filed as now. */
  category: Schema.NullOr(PayeeRef),
  /** Its website, for its brand mark: its subscription's, or its name when that is a domain. */
  vendorDomain: Schema.NullOr(Schema.String),
  count: Schema.Number,
  /** In the workspace currency; null when a row of this payee has no rate for its day. */
  amount: Schema.NullOr(Schema.Number),
  lastSeen: Schema.NullOr(DateOnly),
});
export type PayeeOverviewRow = Wire<typeof PayeeOverviewRow>;

/** A line of `GET /payees/overview` that is not a payee. */
const PayeesLine = Schema.Struct({
  count: Schema.Number,
  /** Null when one of the rows has no rate for its day. */
  amount: Schema.NullOr(Schema.Number),
  lastSeen: Schema.NullOr(DateOnly),
});

/** `GET /payees/overview`. */
export const PayeesOverview = Schema.Struct({
  currency: Schema.String,
  rows: Schema.Array(PayeeOverviewRow),
  /** Payees with a row in the period, for the pager. */
  totalPayees: Schema.Number,
  /**
   * Counted rows that name no payee (an invoice read by its number, a crypto address nobody
   * named). In `totalAmount`, but in no page and not in `totalPayees`. Null when there are none,
   * and when `search` narrows the payees by name.
   */
  withoutPayee: Schema.NullOr(PayeesLine),
  /**
   * Other members' private rows: counted, as on Reports, under the placeholder, with no payee,
   * name or link. In `totalAmount`, never in a page or `totalPayees`. Null when there are none,
   * and with `search`.
   */
  othersPrivate: Schema.NullOr(PayeesLine),
  /**
   * The period's income or spending, as on Reports: every payee, not only this page, with
   * `withoutPayee` and `othersPrivate`. With `search`, the payees found. Null while any row has
   * no rate.
   */
  totalAmount: Schema.NullOr(Schema.Number),
  /**
   * Rows per period for the twelve periods to the one shown (the workspace's months, see
   * `periodBounds`); a refund is not one, as in `count`.
   */
  months: Schema.Array(Schema.Struct({ month: Schema.String, count: Schema.Number })),
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  missingRates: Schema.Array(Schema.String),
});
export type PayeesOverview = Wire<typeof PayeesOverview>;

/** `GET /payees/:id/summary`: the payee card. */
export const PayeeSummary = Schema.Struct({
  currency: Schema.String,
  /** The last twelve months, oldest first, both directions. */
  months: Schema.Array(
    Schema.Struct({
      month: Schema.String,
      spent: Schema.NullOr(Schema.Number),
      received: Schema.NullOr(Schema.Number),
    }),
  ),
  /** Null when a row it adds up has no rate (see `missingRates`). */
  spentLastYear: Schema.NullOr(Schema.Number),
  receivedLastYear: Schema.NullOr(Schema.Number),
  count: Schema.Number,
  /** Payments (not refunds) in the last twelve months: which side the card leads with, rated or not. */
  spentCount: Schema.Number,
  averageSpent: Schema.NullOr(Schema.Number),
  firstSeen: Schema.NullOr(DateOnly),
  lastSeen: Schema.NullOr(DateOnly),
  /** How the payee is written in statements, with the latest such name. */
  aliases: Schema.Array(
    Schema.Struct({ key: Schema.String, example: Schema.NullOr(Schema.String) }),
  ),
  subscriptions: Schema.Array(PayeeRef),
  /** Its website, for its brand mark: its subscription's, or its name when that is a domain. */
  vendorDomain: Schema.NullOr(Schema.String),
  /** Rows whose category nobody chose: what applying the pinned category would change. */
  undecidedCount: Schema.Number,
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  missingRates: Schema.Array(Schema.String),
});
export type PayeeSummary = Wire<typeof PayeeSummary>;

/** `GET /payees/duplicates`: groups of payees whose names look like one business. */
export const PayeeDuplicateGroups = Schema.Array(
  Schema.Struct({
    payees: Schema.Array(
      Schema.Struct({
        ...PayeeLogo.fields,
        id: Schema.String,
        name: Schema.String,
        count: Schema.Number,
      }),
    ),
  }),
);
export type PayeeDuplicateGroups = Wire<typeof PayeeDuplicateGroups>;

/** `POST /payees/:id/apply-category` and `DELETE /payees/:id/aliases/:key`. */
export const PayeeChangeResult = Schema.Struct({ updated: Schema.Number });
export type PayeeChangeResult = Wire<typeof PayeeChangeResult>;

/**
 * `GET /payees/:id/counts-as-flow`: whether every transfer to this crypto
 * address counts as income or spending, and how many of its rows turning that
 * over now would change (rows set by hand, private rows and transfer legs stay).
 */
export const PayeeFlowRule = Schema.Struct({
  countsAsFlow: Schema.Boolean,
  /** The payee stands for a crypto address: only such a payee takes the rule. */
  isAddress: Schema.Boolean,
  willChange: Schema.Number,
});
export type PayeeFlowRule = Wire<typeof PayeeFlowRule>;

/**
 * `GET /payees/:id/peers`: the payee month by month against the biggest other
 * payees of its category, for the payee card's comparison chart.
 */
export const PayeePeers = Schema.Struct({
  currency: Schema.String,
  direction: Schema.Literals(['expense', 'income']),
  /** Its default category, or the one most of its rows are filed under; null when none. */
  category: Schema.NullOr(PayeeRef),
  /** The last twelve months, oldest first; every series has a value for each. */
  months: Schema.Array(Schema.String),
  series: Schema.Array(
    Schema.Struct({
      payeeId: Schema.String,
      name: Schema.String,
      values: Schema.Array(Schema.Number),
      isSelf: Schema.Boolean,
    }),
  ),
  missingRates: Schema.Array(Schema.String),
  /** The same, each with the first day a rate is missing from. */
  missing: Schema.Array(MissingRate),
});
export type PayeePeers = Wire<typeof PayeePeers>;
