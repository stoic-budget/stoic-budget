import * as Schema from 'effect/Schema';
import * as Struct from 'effect/Struct';
import { DateOnly, DecimalString, Timestamp, type Wire } from '../common/wire';
import { PayeeRef } from '../payees/payees';
import { StatementStatus } from '../statements/statement-list';
import { TransactionListItem } from '../transactions/transaction-list';

/** A workspace tag, shared by files, statements and transactions. */
export const StorageTag = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  color: Schema.NullOr(Schema.String),
  /** Set on the Tags page; absent where a tag is embedded in another record. */
  description: Schema.optional(Schema.NullOr(Schema.String)),
  tagDate: Schema.optional(Schema.NullOr(DateOnly)),
  /** Seen by the member who made it alone; absent where a tag is embedded in another record. */
  isPrivate: Schema.optional(Schema.Boolean),
  /** `habit`: a private tag marking purchases of a habit, with an icon. */
  kind: Schema.optional(Schema.Literals(['tag', 'habit'])),
  /** A Lucide icon, `lucide:<name>`; a habit's. */
  icon: Schema.optional(Schema.NullOr(Schema.String)),
});
export type StorageTag = Wire<typeof StorageTag>;

/** `GET /tags`: a tag with how many statements, receipts and transactions carry it. */
export const TagListItem = Schema.Struct({
  ...StorageTag.fields,
  usageCount: Schema.Number,
});
export type TagListItem = Wire<typeof TagListItem>;

export const TagList = Schema.Array(TagListItem);
export type TagList = Wire<typeof TagList>;

/** `GET /storage/tags`, `GET /transactions/:id/tags` and `GET /receipts/:id/tags`. */
export const StorageTagList = Schema.Array(StorageTag);
export type StorageTagList = Wire<typeof StorageTagList>;

/**
 * `GET /tags/transaction-links`: which tags each transaction carries, its own
 * and those of its statement and receipt, one pair per transaction and tag.
 */
export const TransactionTagLinks = Schema.Array(
  Schema.Struct({ transactionId: Schema.String, tagId: Schema.String }),
);
export type TransactionTagLinks = Wire<typeof TransactionTagLinks>;

export const StorageFolder = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  /** null for a folder the system made: it cannot be edited. */
  userId: Schema.NullOr(Schema.String),
  tagId: Schema.NullOr(Schema.String),
  /** Loaded with the file a folder holds, not in the folder list. */
  tag: Schema.optional(Schema.NullOr(StorageTag)),
});
export type StorageFolder = Wire<typeof StorageFolder>;

/** `GET /storage/folders`. */
export const StorageFolderList = Schema.Array(StorageFolder);
export type StorageFolderList = Wire<typeof StorageFolderList>;

/** A saved filter set of the file list; the filters are read leniently by the page. */
export const StorageViewItem = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  filters: Schema.Record(Schema.String, Schema.Unknown),
  createdAt: Timestamp,
});
export type StorageViewItem = Wire<typeof StorageViewItem>;

/** `GET /storage/views`. */
export const StorageViewList = Schema.Array(StorageViewItem);
export type StorageViewList = Wire<typeof StorageViewList>;

export const FilePermissionType = Schema.Literals(['owner', 'editor', 'viewer', 'downloader']);
export type FilePermissionType = Wire<typeof FilePermissionType>;

/** Whether the uploaded file is on disk, in the database, both or lost. */
export const FileAvailability = Schema.Struct({
  onDisk: Schema.Boolean,
  inDb: Schema.Boolean,
  status: Schema.Literals(['disk', 'db', 'both', 'missing']),
});
export type FileAvailability = Wire<typeof FileAvailability>;

const FileCategory = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  color: Schema.NullOr(Schema.String),
  icon: Schema.NullOr(Schema.String),
  isEnabled: Schema.Boolean,
});

/**
 * The statement behind a file, as the storage pages show it. The row carries
 * more (and must keep `filePath`, a server path, out of any contract).
 */
export const StorageStatement = Schema.Struct({
  id: Schema.String,
  fileName: Schema.String,
  fileType: Schema.String,
  fileSize: Schema.Number,
  bankName: Schema.String,
  accountNumber: Schema.NullOr(Schema.String),
  statementDateFrom: Schema.NullOr(DateOnly),
  statementDateTo: Schema.NullOr(DateOnly),
  status: StatementStatus,
  /** Null, with `totalCredit`, when the rows are in more than one currency. */
  totalDebit: Schema.NullOr(DecimalString),
  totalCredit: Schema.NullOr(DecimalString),
  currency: Schema.String,
  createdAt: Timestamp,
  deletedAt: Schema.NullOr(Timestamp),
  categoryId: Schema.NullOr(Schema.String),
  category: Schema.NullOr(FileCategory),
  folderId: Schema.NullOr(Schema.String),
  folder: Schema.NullOr(StorageFolder),
  tags: Schema.Array(StorageTag),
});
export type StorageStatement = Wire<typeof StorageStatement>;

/** One row of `GET /storage/files`: the statement plus what the caller may do with it. */
export const StorageFile = Schema.Struct({
  ...StorageStatement.fields,
  isOwner: Schema.Boolean,
  /** Absent for a file shared with the caller by a permission that has since gone. */
  permissionType: Schema.optional(FilePermissionType),
  canReshare: Schema.Boolean,
  sharedLinksCount: Schema.Number,
  fileAvailability: FileAvailability,
  /** False when the file is not the viewer's to open: its name reads as a placeholder. */
  fileAvailable: Schema.optional(Schema.Boolean),
});
export type StorageFile = Wire<typeof StorageFile>;

export const StorageFileList = Schema.Array(StorageFile);
export type StorageFileList = Wire<typeof StorageFileList>;

export const SharePermissionLevel = Schema.Literals(['view', 'download', 'edit']);
export type SharePermissionLevel = Wire<typeof SharePermissionLevel>;

/** A public link to a file. The password comes back masked, never as its hash. */
export const SharedLinkItem = Schema.Struct({
  id: Schema.String,
  token: Schema.String,
  permission: SharePermissionLevel,
  expiresAt: Schema.NullOr(Timestamp),
  /** '******' when a password is set. */
  password: Schema.NullOr(Schema.String),
  status: Schema.Literals(['active', 'expired', 'revoked']),
  accessCount: Schema.Number,
  lastAccessedAt: Schema.NullOr(Timestamp),
  allowAnonymous: Schema.Boolean,
  description: Schema.NullOr(Schema.String),
  createdAt: Timestamp,
});
export type SharedLinkItem = Wire<typeof SharedLinkItem>;

const PersonRef = Schema.Struct({ id: Schema.String, email: Schema.String, name: Schema.String });

/** A member a file is shared with, and who shared it. */
export const FilePermissionItem = Schema.Struct({
  id: Schema.String,
  user: PersonRef,
  grantedBy: PersonRef,
  permissionType: FilePermissionType,
  canReshare: Schema.Boolean,
  expiresAt: Schema.NullOr(Timestamp),
  isActive: Schema.Boolean,
  createdAt: Timestamp,
});
export type FilePermissionItem = Wire<typeof FilePermissionItem>;

/** A transaction of a stored statement, with its single-amount column. */
export const StatementTransaction = Schema.Struct({
  ...TransactionListItem.fields,
  amount: Schema.NullOr(DecimalString),
  /** Who was paid; null on another member's private row. The drawer files the payee from it. */
  payee: Schema.optional(Schema.NullOr(PayeeRef)),
  /** The parts of one split share the group: the drawer offers to undo it. */
  splitGroupId: Schema.optional(Schema.NullOr(Schema.String)),
  splitIndex: Schema.optional(Schema.NullOr(Schema.Number)),
});
export type StatementTransaction = Wire<typeof StatementTransaction>;

/** `GET /storage/files/:id`. */
export const StorageFileDetails = Schema.Struct({
  statement: StorageStatement,
  transactions: Schema.Array(StatementTransaction),
  sharedLinks: Schema.Array(SharedLinkItem),
  permissions: Schema.Array(FilePermissionItem),
  tags: Schema.Array(StorageTag),
  isOwner: Schema.Boolean,
  userPermission: Schema.optional(FilePermissionType),
  /** Whether the caller may share the file: links and grants. */
  canShare: Schema.Boolean,
  /** Whether the caller may download the file itself. */
  canDownload: Schema.Boolean,
  fileAvailability: FileAvailability,
});
export type StorageFileDetails = Wire<typeof StorageFileDetails>;

/**
 * `GET /storage/shared/:token`: public. Only what the shared page shows; the
 * transactions are left out (an empty list) for a view-only link.
 */
export const SharedFileAccess = Schema.Struct({
  statement: Schema.Struct({
    fileName: Schema.String,
    bankName: Schema.String,
    fileSize: Schema.Number,
    accountNumber: Schema.NullOr(Schema.String),
  }),
  /** No split markers: an anonymous reader has no use for how the owner filed the rows. */
  transactions: Schema.Array(
    StatementTransaction.mapFields(Struct.omit(['splitGroupId', 'splitIndex'])),
  ),
  permission: SharePermissionLevel,
  canDownload: Schema.Boolean,
});
export type SharedFileAccess = Wire<typeof SharedFileAccess>;

/** One row of `GET /transactions/:id/attachments`. */
export const TransactionAttachment = Schema.Struct({
  id: Schema.String,
  transactionId: Schema.String,
  fileName: Schema.String,
  mimeType: Schema.String,
  /** bigint column: a decimal string. */
  fileSize: DecimalString,
  createdAt: Timestamp,
});
export type TransactionAttachment = Wire<typeof TransactionAttachment>;

export const TransactionAttachmentList = Schema.Array(TransactionAttachment);
export type TransactionAttachmentList = Wire<typeof TransactionAttachmentList>;
