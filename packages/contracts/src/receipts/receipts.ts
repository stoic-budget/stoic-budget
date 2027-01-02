import * as Schema from 'effect/Schema';
import * as Struct from 'effect/Struct';
import { DateOnly, DecimalString, Timestamp, type Wire } from '../common/wire';

export const ReceiptTransactionMatch = Schema.Struct({
  transactionIds: Schema.Array(Schema.String),
  kind: Schema.Literals(['single', 'multi']),
  score: Schema.Number,
  computedAt: Schema.String,
});
export type ReceiptTransactionMatch = Wire<typeof ReceiptTransactionMatch>;

/** An OpenStreetMap place the user picked for a receipt. */
export const ReceiptPlace = Schema.Struct({
  name: Schema.String,
  category: Schema.NullOr(Schema.String),
  osmType: Schema.Literals(['node', 'way', 'relation']),
  osmId: Schema.String,
});
export type ReceiptPlace = Wire<typeof ReceiptPlace>;

export const ReceiptLocationSource = Schema.Literals([
  'merchant_address',
  'exif',
  'device',
  'manual',
  'fiscal_qr',
  'place',
]);
export type ReceiptLocationSource = Wire<typeof ReceiptLocationSource>;

/** jsonb written by the importers and the scan pipeline: every key may be missing. */
const ReceiptMetadata = Schema.Struct({
  attachments: Schema.optional(
    Schema.Array(
      Schema.Struct({
        id: Schema.optional(Schema.String),
        filename: Schema.optional(Schema.String),
        mimeType: Schema.optional(Schema.String),
        size: Schema.optional(Schema.Number),
      }),
    ),
  ),
  transactionMatch: Schema.optional(Schema.NullOr(ReceiptTransactionMatch)),
  place: Schema.optional(ReceiptPlace),
});

/** What a receipt keeps of a structured e-invoice's XML (XRechnung, ZUGFeRD / Factur-X). */
export const EInvoiceSummary = Schema.Struct({
  syntax: Schema.Literals(['ubl', 'cii']),
  profile: Schema.NullOr(Schema.String),
  /** False for ZUGFeRD MINIMUM / BASIC-WL: not an e-invoice in Germany. */
  meetsEn16931: Schema.Boolean,
  typeCode: Schema.NullOr(Schema.String),
  number: Schema.NullOr(Schema.String),
  dueDate: Schema.NullOr(Schema.String),
  deliveryDate: Schema.NullOr(Schema.String),
  iban: Schema.NullOr(Schema.String),
  seller: Schema.Struct({
    name: Schema.NullOr(Schema.String),
    vatId: Schema.NullOr(Schema.String),
    taxNumber: Schema.NullOr(Schema.String),
    countryCode: Schema.NullOr(Schema.String),
  }),
  reverseCharge: Schema.Boolean,
  vat: Schema.Array(
    Schema.Struct({
      category: Schema.String,
      rate: Schema.NullOr(Schema.Number),
      base: Schema.Number,
      tax: Schema.Number,
      exemptionReason: Schema.NullOr(Schema.String),
    }),
  ),
  /** What is left to pay; the receipt's amount is the invoice total. Missing on older receipts. */
  amountDue: Schema.optional(Schema.NullOr(Schema.Number)),
  /** Total minus amount due: a deposit, or paid before the invoice came. */
  prepaid: Schema.optional(Schema.NullOr(Schema.Number)),
});
export type EInvoiceSummary = Wire<typeof EInvoiceSummary>;

/** jsonb from the extraction: every key may be missing. */
const ReceiptParsedData = Schema.Struct({
  amount: Schema.optional(Schema.Number),
  currency: Schema.optional(Schema.String),
  vendor: Schema.optional(Schema.String),
  merchantAddress: Schema.optional(Schema.String),
  date: Schema.optional(Schema.String),
  tax: Schema.optional(Schema.Number),
  paymentMethod: Schema.optional(Schema.String),
  category: Schema.optional(Schema.String),
  categoryId: Schema.optional(Schema.String),
  lineItems: Schema.optional(
    Schema.Array(
      Schema.Struct({
        description: Schema.String,
        amount: Schema.Number,
        categoryId: Schema.optional(Schema.NullOr(Schema.String)),
      }),
    ),
  ),
  /**
   * Lines read off a photo or a scan that nobody has confirmed: no split, export or total counts
   * them, and only the server writes them.
   */
  draftLineItems: Schema.optional(
    Schema.Array(Schema.Struct({ description: Schema.String, amount: Schema.Number })),
  ),
  transactionType: Schema.optional(Schema.Literals(['unknown', 'income', 'expense', 'transfer'])),
  confidence: Schema.optional(Schema.Number),
  validationIssues: Schema.optional(Schema.Array(Schema.String)),
  /** The date someone said is right after it was read both ways (YYYY-MM-DD). */
  dateOrderConfirmed: Schema.optional(Schema.NullOr(Schema.String)),
  /** Set when the file is a structured e-invoice, read from its XML. */
  einvoice: Schema.optional(EInvoiceSummary),
});

/** `GET /receipts/:id`, and a row of `GET /receipts`. */
export const ReceiptRecord = Schema.Struct({
  id: Schema.String,
  statementId: Schema.NullOr(Schema.String),
  transactionId: Schema.NullOr(Schema.String),
  /**
   * Approval booked `transactionId` itself (it goes when the receipt is
   * deleted), or attached the receipt to a row that already existed (false).
   * Null when unknown: approved before the app kept it.
   */
  createdTransaction: Schema.optional(Schema.NullOr(Schema.Boolean)),
  source: Schema.Literals(['upload', 'telegram', 'scan', 'imap', 'peppol']),
  subject: Schema.String,
  sender: Schema.String,
  receivedAt: Timestamp,
  status: Schema.Literals([
    'new',
    'parsed',
    'needs_review',
    'draft',
    'reviewed',
    'approved',
    'rejected',
    'failed',
  ]),
  stage: Schema.Literals(['submit', 'approve', 'pay']),
  language: Schema.NullOr(Schema.String),
  metadata: Schema.NullOr(ReceiptMetadata),
  parsedData: Schema.NullOr(ReceiptParsedData),
  confidence: Schema.NullOr(DecimalString),
  taxAmount: Schema.NullOr(DecimalString),
  isDuplicate: Schema.Boolean,
  duplicateOfId: Schema.NullOr(Schema.String),
  locationLat: Schema.NullOr(Schema.Number),
  locationLng: Schema.NullOr(Schema.Number),
  locationSource: Schema.NullOr(ReceiptLocationSource),
  locationAccuracyM: Schema.NullOr(Schema.Number),
  locationUpdatedAt: Schema.NullOr(Timestamp),
  /** The category `parsedData.categoryId` names, looked up for display. */
  category: Schema.NullOr(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      color: Schema.NullOr(Schema.String),
      icon: Schema.NullOr(Schema.String),
    }),
  ),
  /** The transaction it documents is split by its items (single-receipt reads only). */
  transactionSplit: Schema.optional(Schema.Boolean),
  /**
   * The transaction it was attached to without booking it (a bank row): its
   * figures are the ones that count, so the page names them beside the
   * receipt's own, which stay locked (single-receipt reads only). For a split
   * row, `amount` is the part it is attached to and `splitTotal` the whole
   * charge; `amountForeign` is what the row moved in another currency.
   */
  attachedRow: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        id: Schema.String,
        statementId: Schema.NullOr(Schema.String),
        transactionDate: DateOnly,
        amount: Schema.Number,
        currency: Schema.String,
        amountForeign: Schema.NullOr(Schema.Number),
        amountForeignCurrency: Schema.NullOr(Schema.String),
        transactionType: Schema.Literals(['income', 'expense']),
        counterpartyName: Schema.NullOr(Schema.String),
        categoryId: Schema.NullOr(Schema.String),
        splitTotal: Schema.NullOr(Schema.Number),
        /** The categories of every part of that split, null for a row that is not split. */
        splitCategoryIds: Schema.NullOr(Schema.Array(Schema.NullOr(Schema.String))),
        /** On a filed tax return: its category stays, so a pick on the receipt is not taken. */
        taxLocked: Schema.Boolean,
        /**
         * One order paid in this many charges, the row being one of them: the match's `multi`,
         * while the receipt's total still equals those charges together.
         */
        paidInCharges: Schema.NullOr(Schema.Number),
      }),
    ),
  ),
  createdAt: Timestamp,
});
export type ReceiptRecord = Wire<typeof ReceiptRecord>;

/**
 * A receipt as its writes answer (`PATCH /receipts/:id`, its location, a scan,
 * an upload): the stored row, without the category looked up for display.
 */
export const ReceiptRecordUpdate = ReceiptRecord.mapFields(
  Struct.omit(['category', 'transactionSplit', 'attachedRow']),
);
export type ReceiptRecordUpdate = Wire<typeof ReceiptRecordUpdate>;

/** `POST /receipts/upload`. */
export const ReceiptUploadResult = Schema.Struct({ receipts: Schema.Array(ReceiptRecordUpdate) });
export type ReceiptUploadResult = Wire<typeof ReceiptUploadResult>;

/** `GET /receipts`. */
export const ReceiptListPage = Schema.Struct({
  data: Schema.Array(ReceiptRecord),
  total: Schema.Number,
  page: Schema.Number,
  limit: Schema.Number,
});
export type ReceiptListPage = Wire<typeof ReceiptListPage>;

/**
 * `GET`/`PUT /receipts/:id/tax`: the tax on the transaction the receipt books
 * or documents, which is where every tax figure is summed from.
 */
export const ReceiptTax = Schema.Struct({
  /** Null while the receipt has no transaction yet: there is nothing to tax. */
  transactionId: Schema.NullOr(Schema.String),
  /** Whether the workspace charges VAT. When it does not, no rate applies. */
  assessable: Schema.Boolean,
  /** The row is on a filed return and keeps the rate it was filed with. */
  locked: Schema.Boolean,
  taxRateId: Schema.NullOr(Schema.String),
  taxSource: Schema.NullOr(Schema.Literals(['manual', 'rule', 'default', 'parsed'])),
  taxAmount: Schema.NullOr(DecimalString),
});
export type ReceiptTax = Wire<typeof ReceiptTax>;

/** `GET /receipts/:id/transaction-matches`: bank rows the receipt could belong to. */
export const ReceiptTransactionMatches = Schema.Struct({
  suggestion: Schema.NullOr(ReceiptTransactionMatch),
  /** True when a suggestion is stored but names a row the viewer may not read; nothing more about it. */
  suggestionUnavailable: Schema.optionalKey(Schema.Boolean),
  data: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      transactionDate: Schema.String,
      counterpartyName: Schema.String,
      amount: Schema.Number,
      currency: Schema.String,
      score: Schema.Number,
      daysApart: Schema.Number,
    }),
  ),
});
export type ReceiptTransactionMatches = Wire<typeof ReceiptTransactionMatches>;

/** `GET /receipts/:id/split-suggestion`: the receipt's lines grouped by category. */
export const ReceiptSplitSuggestion = Schema.Struct({
  transactionId: Schema.String,
  total: Schema.Number,
  currency: Schema.String,
  parts: Schema.Array(
    Schema.Struct({
      categoryId: Schema.NullOr(Schema.String),
      categoryName: Schema.NullOr(Schema.String),
      amount: Schema.Number,
      items: Schema.Array(Schema.String),
    }),
  ),
  splittable: Schema.Boolean,
  /** The line items with the category the suggestion assigned to each. */
  items: Schema.Array(
    Schema.Struct({
      description: Schema.String,
      amount: Schema.Number,
      categoryId: Schema.NullOr(Schema.String),
    }),
  ),
  /** The transaction is split already: undo that first, nothing is suggested. */
  alreadySplit: Schema.Boolean,
  /** Where items without a category go: the receipt's, else the transaction's category. */
  fallbackCategoryId: Schema.NullOr(Schema.String),
});
export type ReceiptSplitSuggestion = Wire<typeof ReceiptSplitSuggestion>;

/** `GET /maps/styles`: the map styles the tile proxy serves. */
export const MapStyles = Schema.Struct({
  styles: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
  defaultStyleId: Schema.NullOr(Schema.String),
});
export type MapStyles = Wire<typeof MapStyles>;

/** `POST /receipts/:id/approve`: the receipt, the row it became or joined, and which. */
export const ReceiptApproval = Schema.Struct({
  receipt: ReceiptRecordUpdate,
  /** Null when the row is another member's private row: the answer does not name it. */
  transaction: Schema.NullOr(Schema.Struct({ id: Schema.String })),
  /** True when the receipt was attached to an existing bank row. */
  attached: Schema.Boolean,
  /**
   * The row it was attached to stays waiting in Review: its statement is held for a check
   * until the discrepancy is confirmed on its page (#1770).
   */
  rowHeld: Schema.Boolean,
});
export type ReceiptApproval = Wire<typeof ReceiptApproval>;

/** `POST /receipts/:id/split`: the split applied, and the rows it made. */
export const ReceiptSplitResult = Schema.Struct({
  suggestion: ReceiptSplitSuggestion,
  transactions: Schema.Array(Schema.Struct({ id: Schema.String })),
});
export type ReceiptSplitResult = Wire<typeof ReceiptSplitResult>;
