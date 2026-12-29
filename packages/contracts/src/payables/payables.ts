import * as Schema from 'effect/Schema';
import { RecurrenceRule } from '../common/recurrence';
import { DateOnly, DecimalString, MissingRate, Timestamp, type Wire } from '../common/wire';
import { StorageTag } from '../storage/storage';
import { LateReason } from './late-reasons';

export const PayableStatus = Schema.Literals([
  'to_pay',
  'scheduled',
  'partially_paid',
  'paid',
  'overdue',
  'archived',
]);
export type PayableStatus = Wire<typeof PayableStatus>;

export const PayableSource = Schema.Literals(['statement', 'invoice', 'manual']);
export type PayableSource = Wire<typeof PayableSource>;

/** `payable` is money the workspace owes; `receivable` is money owed to it. */
export const PayableDirection = Schema.Literals(['payable', 'receivable']);
export type PayableDirection = Wire<typeof PayableDirection>;

/** A bill to pay or an amount to receive, as `GET /payables` lists it. */
export const Payable = Schema.Struct({
  id: Schema.String,
  workspaceId: Schema.String,
  direction: PayableDirection,
  vendor: Schema.String,
  amount: DecimalString,
  currency: Schema.String,
  dueDate: Schema.NullOr(DateOnly),
  status: PayableStatus,
  /** The sum of the payments recorded against the bill. */
  paidAmount: DecimalString,
  /** Of what was paid, how much has no transaction yet; on list rows only. */
  unbookedAmount: Schema.optional(DecimalString),
  /** A receivable settled at zero because issued credit notes took its whole invoice, with nothing paid. List rows only. */
  creditedInFull: Schema.optional(Schema.Boolean),
  /** On a receivable raised by an invoice: what that invoice owes back to the client, its page's figure. List rows only. */
  invoiceOwedBack: Schema.optional(Schema.Number),
  linkedTransactionId: Schema.NullOr(Schema.String),
  source: PayableSource,
  isRecurring: Schema.Boolean,
  /** When the bill repeats; null for a one-off. */
  recurrence: Schema.NullOr(RecurrenceRule),
  /** The series of a repeating bill: every occurrence shares it. */
  seriesId: Schema.NullOr(Schema.String),
  /** The day the rule put this occurrence on, before it was moved or shifted off a weekend. */
  occurrenceDate: Schema.NullOr(DateOnly),
  /** The series amount, when this occurrence's amount was changed for it alone. */
  baseAmount: Schema.NullOr(DecimalString),
  /** Skipped: this occurrence is not owed, the series goes on. */
  skippedAt: Schema.NullOr(Timestamp),
  remindDaysBefore: Schema.Number,
  comment: Schema.NullOr(Schema.String),
  /** The loan account this bill is a payment of; its terms own the rule and the amounts. */
  loanWalletId: Schema.NullOr(Schema.String),
  /** Why it was paid late, as the person said it. */
  lateReason: Schema.NullOr(LateReason),
  lateReasonNote: Schema.NullOr(Schema.String),
  statementId: Schema.NullOr(Schema.String),
  /** The workspace tags on the bill; on list rows and single reads. */
  tags: Schema.optional(Schema.Array(StorageTag)),
  paidAt: Schema.NullOr(Timestamp),
  dueSoonNotifiedAt: Schema.NullOr(Timestamp),
  createdById: Schema.NullOr(Schema.String),
  createdAt: Timestamp,
  updatedAt: Timestamp,
  deletedAt: Schema.NullOr(Timestamp),
});
export type Payable = Wire<typeof Payable>;

/** `POST /payables/allocate`: the bills a payment was spread over. */
export const PayableList = Schema.Array(Payable);
export type PayableList = Wire<typeof PayableList>;

/** `GET /payables`. */
export const PayableListPage = Schema.Struct({
  data: Schema.Array(Payable),
  total: Schema.Number,
  page: Schema.Number,
  limit: Schema.Number,
  totalPages: Schema.Number,
});
export type PayableListPage = Wire<typeof PayableListPage>;

/** `GET /payables/summary`, for one direction. */
export const PayablesSummary = Schema.Struct({
  toPay: Schema.NullOr(Schema.Number),
  overdue: Schema.NullOr(Schema.Number),
  dueThisWeek: Schema.NullOr(Schema.Number),
  paidThisMonth: Schema.NullOr(Schema.Number),
  paidTotal: Schema.NullOr(Schema.Number),
  toPayCount: Schema.Number,
  overdueCount: Schema.Number,
  paidTotalCount: Schema.Number,
  dueThisWeekCount: Schema.Number,
  /** Marked paid or received with no money in an account yet, and how many bills. */
  unbookedTotal: Schema.NullOr(Schema.Number),
  unbookedCount: Schema.Number,
  /**
   * What came in past what the bills now ask for: a credit note or an edit lowered a paid bill
   * after its payments. On receivables, money owed back to clients (no refund can be recorded yet).
   */
  overpaidTotal: Schema.NullOr(Schema.Number),
  /** Currencies whose bills were converted into the workspace currency for these totals (not those without a rate). */
  convertedCurrencies: Schema.Array(Schema.String),
  /** Currencies with no rate to the workspace's: a figure that adds one is null. Only when there are any. */
  missingRates: Schema.optionalKey(Schema.Array(Schema.String)),
  /** The same, each with the earliest day a manual rate must cover. */
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
});
export type PayablesSummary = Wire<typeof PayablesSummary>;

/** One payment against a bill; a bill may have several. */
export const PayablePayment = Schema.Struct({
  id: Schema.String,
  payableId: Schema.String,
  amount: DecimalString,
  /** What the processor kept: the bank received `amount - feeAmount`. */
  feeAmount: DecimalString,
  paidOn: DateOnly,
  transactionId: Schema.NullOr(Schema.String),
  comment: Schema.NullOr(Schema.String),
  createdAt: Timestamp,
});
export type PayablePayment = Wire<typeof PayablePayment>;

export const PayablePaymentList = Schema.Array(PayablePayment);
export type PayablePaymentList = Wire<typeof PayablePaymentList>;

/** A transaction that may be the payment of a bill. */
export const PaymentCandidate = Schema.Struct({
  id: Schema.String,
  transactionDate: Schema.String,
  amount: DecimalString,
  currency: Schema.String,
  counterpartyName: Schema.String,
  paymentPurpose: Schema.String,
  /** The counterparty or purpose names the bill's vendor. */
  vendorMatch: Schema.Boolean,
});
export type PaymentCandidate = Wire<typeof PaymentCandidate>;

export const PaymentCandidateList = Schema.Array(PaymentCandidate);
export type PaymentCandidateList = Wire<typeof PaymentCandidateList>;

/** `GET /payables/allocation-suggestion/:transactionId`: how a payment would split over open bills. */
export const AllocationSuggestion = Schema.Struct({
  transactionId: Schema.String,
  available: Schema.Number,
  currency: Schema.String,
  exact: Schema.Boolean,
  unallocated: Schema.Number,
  allocations: Schema.Array(
    Schema.Struct({
      payableId: Schema.String,
      vendor: Schema.String,
      dueDate: Schema.NullOr(Schema.String),
      outstanding: Schema.Number,
      amount: Schema.Number,
      partial: Schema.Boolean,
    }),
  ),
});
export type AllocationSuggestion = Wire<typeof AllocationSuggestion>;
