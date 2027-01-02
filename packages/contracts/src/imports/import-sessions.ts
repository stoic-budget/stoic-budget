import * as Schema from 'effect/Schema';
import type { Wire } from '../common/wire';
import { StatementStatus } from '../statements/statement-list';

/** `GET /import-sessions/:id`: what a statement import found, before or after commit. */
export const ImportSessionSummary = Schema.Struct({
  totalTransactions: Schema.Number,
  newCount: Schema.Number,
  matchedCount: Schema.Number,
  skippedCount: Schema.Number,
  conflictedCount: Schema.Number,
  failedCount: Schema.Number,
  conflicts: Schema.Array(
    Schema.Struct({
      transactionIndex: Schema.Number,
      reason: Schema.String,
      confidence: Schema.Number,
    }),
  ),
  warnings: Schema.Array(Schema.String),
  errors: Schema.Array(Schema.String),
});
export type ImportSessionSummary = Wire<typeof ImportSessionSummary>;

/** Free-form parsing bookkeeping the statement keeps; null until there is one. */
const ParsingNote = Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown));

/** `GET /statements/:id/import-preview`. */
export const StatementImportPreview = Schema.Struct({
  statementId: Schema.String,
  status: StatementStatus,
  importPreview: ParsingNote,
});
export type StatementImportPreview = Wire<typeof StatementImportPreview>;

/** `POST /statements/:id/import-commit`: the statement after commit, with its summary. */
export const StatementImportCommit = Schema.Struct({
  statementId: Schema.String,
  status: StatementStatus,
  importCommit: ParsingNote,
});
export type StatementImportCommit = Wire<typeof StatementImportCommit>;

/** `POST /import-sessions/:id/cancel`. */
export const ImportSessionCancelled = Schema.Struct({ cancelled: Schema.Literal(true) });
export type ImportSessionCancelled = Wire<typeof ImportSessionCancelled>;

/** `POST /documents/parse`: the fields read off one uploaded document. */
export const ParsedDocumentResult = Schema.Struct({
  source: Schema.String,
  documentType: Schema.Literals(['receipt', 'invoice', 'bank_statement', 'unknown']),
  transactionType: Schema.Literals(['income', 'expense', 'transfer', 'unknown']),
  totalAmount: Schema.optional(Schema.Number),
  currency: Schema.optional(Schema.String),
  date: Schema.optional(Schema.String),
  vendor: Schema.optional(Schema.String),
  merchantAddress: Schema.optional(Schema.String),
  tax: Schema.optional(Schema.Number),
  taxRate: Schema.optional(Schema.Number),
  subtotal: Schema.optional(Schema.Number),
  lineItems: Schema.Array(
    Schema.Struct({
      description: Schema.String,
      quantity: Schema.optional(Schema.Number),
      unitPrice: Schema.optional(Schema.Number),
      amount: Schema.Number,
      tax: Schema.optional(Schema.Number),
    }),
  ),
  /** Lines read off a photo or a scan, for a person to confirm; `lineItems` is then empty. */
  draftLineItems: Schema.optional(
    Schema.Array(Schema.Struct({ description: Schema.String, amount: Schema.Number })),
  ),
  categoryHint: Schema.optional(Schema.String),
  paymentMethod: Schema.optional(Schema.String),
  documentNumber: Schema.optional(Schema.String),
  confidence: Schema.Number,
  extractionMethod: Schema.Literals([
    'regex',
    'ai',
    'hybrid',
    'ocr_regex',
    'ocr_ai',
    'ocr_hybrid',
    'einvoice_xml',
  ]),
  rawText: Schema.optional(Schema.String),
  /** Per field, how sure the extractor is (0–1). */
  fieldConfidence: Schema.Record(Schema.String, Schema.Number),
  validationIssues: Schema.Array(Schema.String),
  language: Schema.optional(Schema.String),
});
export type ParsedDocumentResult = Wire<typeof ParsedDocumentResult>;
