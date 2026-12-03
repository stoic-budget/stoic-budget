import * as Schema from 'effect/Schema';
import { DecimalString, Timestamp, type Wire } from '../common/wire';
import { FilePermissionItem, FilePermissionType, SharedLinkItem, StorageTag } from './storage';

/** `PATCH /storage/files/:id/tags`: the file's tags once set. */
export const FileTagsUpdate = Schema.Struct({
  id: Schema.String,
  tags: Schema.Array(StorageTag),
});
export type FileTagsUpdate = Wire<typeof FileTagsUpdate>;

/** `PATCH /storage/files/:id/folder`: the folder the file is in now, null for the root. */
export const FileFolderMove = Schema.Struct({ folderId: Schema.NullOr(Schema.String) });
export type FileFolderMove = Wire<typeof FileFolderMove>;

/** `POST /storage/files/:id/trash`. */
export const FileTrashed = Schema.Struct({
  status: Schema.Literals(['trashed', 'already_trashed']),
  deletedAt: Timestamp,
});
export type FileTrashed = Wire<typeof FileTrashed>;

/** `POST /storage/files/:id/trash/restore`: `active` when it was not in the trash. */
export const FileUntrashed = Schema.Struct({
  status: Schema.Literals(['restored', 'active']),
  /** Rows stored while it was in the trash that were treated as copies of its rows. */
  copies: Schema.optional(Schema.Number),
});
export type FileUntrashed = Wire<typeof FileUntrashed>;

/** `DELETE /storage/files/:id/trash`. */
export const FileDeleted = Schema.Struct({ status: Schema.Literal('deleted') });
export type FileDeleted = Wire<typeof FileDeleted>;

/** `POST /storage/files/:id/restore`: the file is back on disk, from the database or a copy. */
export const FileRestored = Schema.Struct({
  status: Schema.Literal('restored'),
  source: Schema.Literals(['db', 'restored']),
});
export type FileRestored = Wire<typeof FileRestored>;

/** `DELETE /storage/folders/:id`: how many of its files went with it. */
export const FolderDeleted = Schema.Struct({
  deleted: Schema.Boolean,
  filesDeleted: Schema.Number,
});
export type FolderDeleted = Wire<typeof FolderDeleted>;

/** `DELETE /storage/views/:id`. */
export const ViewDeleted = Schema.Struct({ deleted: Schema.Boolean });
export type ViewDeleted = Wire<typeof ViewDeleted>;

/** A snapshot of a file: `POST` and `GET /storage/files/:id/versions`. No bytes, no hash. */
export const FileVersionItem = Schema.Struct({
  id: Schema.String,
  statementId: Schema.String,
  createdBy: Schema.String,
  fileName: Schema.String,
  fileType: Schema.String,
  /** bigint column: a decimal string. */
  fileSize: DecimalString,
  createdAt: Timestamp,
});
export type FileVersionItem = Wire<typeof FileVersionItem>;

export const FileVersionList = Schema.Array(FileVersionItem);
export type FileVersionList = Wire<typeof FileVersionList>;

/** `POST /storage/files/bulk/delete` and `/storage/files/bulk/trash/delete`. */
export const BulkFilesDeleted = Schema.Struct({
  deleted: Schema.Number,
  missing: Schema.Number,
  /** Files left as they were: not in the trash, for a delete from the trash. */
  skipped: Schema.optional(Schema.Number),
});
export type BulkFilesDeleted = Wire<typeof BulkFilesDeleted>;

/** `POST /storage/files/trash/bulk/restore`. */
export const BulkFilesRestored = Schema.Struct({
  restored: Schema.Number,
  /** Rows stored while they were in the trash that were treated as copies of their rows. */
  copies: Schema.optional(Schema.Number),
  missing: Schema.Number,
  skipped: Schema.optional(Schema.Number),
});
export type BulkFilesRestored = Wire<typeof BulkFilesRestored>;

/** `POST /storage/files/bulk/download`: where each file the caller may download is served. */
export const BulkFileDownloads = Schema.Struct({
  files: Schema.Array(Schema.Struct({ id: Schema.String, downloadUrl: Schema.String })),
  requested: Schema.Number,
  allowed: Schema.Number,
});
export type BulkFileDownloads = Wire<typeof BulkFileDownloads>;

/** `GET /storage/files/:id/shares`; `PUT /storage/shares/:id` answers one row. */
export const SharedLinkList = Schema.Array(SharedLinkItem);
export type SharedLinkList = Wire<typeof SharedLinkList>;

/** `POST /storage/files/:id/share`: the new link, with the page it opens. */
export const CreatedSharedLink = Schema.Struct({
  ...SharedLinkItem.fields,
  shareUrl: Schema.String,
});
export type CreatedSharedLink = Wire<typeof CreatedSharedLink>;

/** `GET /storage/files/:id/permissions`. */
export const FilePermissionList = Schema.Array(FilePermissionItem);
export type FilePermissionList = Wire<typeof FilePermissionList>;

/** `POST /storage/files/:id/permissions` and `PUT /storage/permissions/:id`: the row as stored. */
export const FilePermissionRecord = Schema.Struct({
  id: Schema.String,
  statementId: Schema.String,
  userId: Schema.String,
  grantedById: Schema.String,
  permissionType: FilePermissionType,
  canReshare: Schema.Boolean,
  expiresAt: Schema.NullOr(Timestamp),
  isActive: Schema.Boolean,
  createdAt: Timestamp,
});
export type FilePermissionRecord = Wire<typeof FilePermissionRecord>;
