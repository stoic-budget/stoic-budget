import * as Schema from 'effect/Schema';
import { DateOnly, DecimalString, Timestamp, type Wire } from '../common/wire';
import {
  Client,
  CreditNoteApplication,
  InvoiceLineItem,
  InvoiceRecurrenceInterval,
  InvoiceStatus,
} from './invoices';

/**
 * A total a write answers: the stored decimal string, or the number it just
 * computed when the write itself recalculated the totals (`PUT /invoices/:id`,
 * `POST /credit-notes`).
 */
const WrittenAmount = Schema.Union([DecimalString, Schema.Number]);

/**
 * `PUT /invoices/:id`, `PUT /invoices/:id/send`, `PUT /invoices/:id/void` and
 * `PUT /invoices/:id/stop-recurring`:
 * the row as stored, without the client or what was paid and credited. The
 * page reads the invoice back whole by its id.
 */
export const InvoiceWritten = Schema.Struct({
  id: Schema.String,
  clientId: Schema.String,
  invoiceNumber: Schema.NullOr(Schema.String),
  status: InvoiceStatus,
  issueDate: DateOnly,
  dueDate: DateOnly,
  currency: Schema.String,
  pricesIncludeTax: Schema.Boolean,
  pricingVersion: Schema.optional(Schema.Number),
  subtotal: WrittenAmount,
  taxTotal: WrittenAmount,
  total: WrittenAmount,
  notes: Schema.NullOr(Schema.String),
  payableId: Schema.NullOr(Schema.String),
  journalEntryId: Schema.NullOr(Schema.String),
  isRecurring: Schema.Boolean,
  recurrenceInterval: Schema.NullOr(InvoiceRecurrenceInterval),
  nextIssueDate: Schema.NullOr(DateOnly),
  recurrenceEndDate: Schema.NullOr(DateOnly),
  buyerReference: Schema.NullOr(Schema.String),
  deliveryDate: Schema.NullOr(DateOnly),
  /** Only `PUT /invoices/:id` answers the lines, as they now stand. */
  lineItems: Schema.optional(Schema.Array(InvoiceLineItem)),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type InvoiceWritten = Wire<typeof InvoiceWritten>;

const CreditNoteStatus = Schema.Literals(['issued', 'void']);

const creditNoteRow = {
  id: Schema.String,
  clientId: Schema.String,
  creditNoteNumber: Schema.NullOr(Schema.String),
  status: CreditNoteStatus,
  issueDate: DateOnly,
  currency: Schema.String,
  pricesIncludeTax: Schema.Boolean,
  pricingVersion: Schema.optional(Schema.Number),
  subtotal: DecimalString,
  taxTotal: DecimalString,
  total: DecimalString,
  reason: Schema.NullOr(Schema.String),
  journalEntryId: Schema.NullOr(Schema.String),
  createdAt: Timestamp,
};

/**
 * `POST /credit-notes` and `DELETE /credit-notes/:id` (which voids it): the
 * note as stored. Raising one answers the totals it computed, as numbers.
 */
export const CreditNoteWritten = Schema.Struct({
  ...creditNoteRow,
  subtotal: WrittenAmount,
  taxTotal: WrittenAmount,
  total: WrittenAmount,
});
export type CreditNoteWritten = Wire<typeof CreditNoteWritten>;

/** `GET /credit-notes`: the notes with their client, newest first. */
export const CreditNoteListPage = Schema.Struct({
  data: Schema.Array(Schema.Struct({ ...creditNoteRow, client: Client })),
  total: Schema.Number,
  page: Schema.Number,
  limit: Schema.Number,
  totalPages: Schema.Number,
});
export type CreditNoteListPage = Wire<typeof CreditNoteListPage>;

/** `GET /credit-notes/:id`: the note with its client, its lines and where it was applied. */
export const CreditNoteDetail = Schema.Struct({
  ...creditNoteRow,
  client: Client,
  lineItems: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      description: Schema.String,
      quantity: DecimalString,
      unitPrice: DecimalString,
      unitCode: Schema.String,
      adjustmentPercent: Schema.NullOr(DecimalString),
      taxRateId: Schema.NullOr(Schema.String),
      categoryId: Schema.NullOr(Schema.String),
      sortOrder: Schema.Number,
    }),
  ),
  applications: Schema.Array(CreditNoteApplication),
});
export type CreditNoteDetail = Wire<typeof CreditNoteDetail>;
