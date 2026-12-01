import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { APP_SLUG } from '../../common/brand';
import { resolveInUploadsDir, resolveUploadsDir } from '../../common/utils/uploads.util';
import { FILE_COLUMNS, snake } from '../backups/backup-file-columns';
import { reportsDirOf } from '../reports/helpers/reports-dir.util';
import { ATTACHMENTS_SUBDIR } from '../transactions/services/transaction-attachment-files';
import { BACKGROUND_DIRECTORY, BACKGROUND_URL_PREFIX } from './workspace-background.constants';

type Query = (sql: string, params: unknown[]) => Promise<Array<Record<string, unknown>>>;

/** A column that names stored files, and the file on disk a value of it stands for. */
type Reference = {
  table: string;
  column: string;
  /** The column holding the workspace id: `id` for the workspace's own row. */
  key: string;
  /** A text[] column: every element names a file. */
  list?: boolean;
  /** The file a value names when it is in the shape the server writes; null otherwise. */
  owns: (value: string) => string | null;
  /** The file any value reaches, whatever its shape: what keeps a file. */
  reaches: (value: string) => string | null;
};

/** A document path the server wrote: anywhere under uploads, never the folder itself. */
const inUploads = (value: string) => {
  const file = resolveInUploadsDir(value);
  return file === path.resolve(resolveUploadsDir()) ? null : file;
};
const inFolder = (directory: string) => (value: string) =>
  path.join(resolveUploadsDir(), directory, path.basename(value));
/** A bare file name, as uploads store it: `x/../name` or `a/name` is someone else's file. */
const named = (directory: string) => (value: string) =>
  value && value === path.basename(value) && value !== '..' && value !== '.'
    ? inFolder(directory)(value)
    : null;

const BACKGROUND = `${BACKGROUND_URL_PREFIX}/`;

/**
 * Every column that names a file a workspace owns (#642). Documents name a
 * full path; the rest a file name in a folder of their own. FILE_COLUMNS is
 * the list backups use, so a picture column added there is removed here too.
 * A value is owned only in the shape the server writes it (the background
 * can be set through the API), and every shape that reaches a file keeps it.
 */
export const REFERENCES: Reference[] = [
  {
    table: 'statements',
    column: 'file_path',
    key: 'workspace_id',
    owns: inUploads,
    reaches: inUploads,
  },
  {
    table: 'receipts',
    column: 'attachment_paths',
    key: 'workspace_id',
    list: true,
    owns: inUploads,
    reaches: inUploads,
  },
  {
    table: 'report_history',
    column: 'file_path',
    key: 'workspace_id',
    owns: inUploads,
    reaches: inUploads,
  },
  {
    table: 'transaction_attachments',
    column: 'stored_file_name',
    key: 'workspace_id',
    owns: named(ATTACHMENTS_SUBDIR),
    reaches: inFolder(ATTACHMENTS_SUBDIR),
  },
  {
    table: 'workspaces',
    column: 'background_image',
    key: 'id',
    // A built-in background is not a file.
    owns: value =>
      value.startsWith(BACKGROUND)
        ? named(BACKGROUND_DIRECTORY)(value.slice(BACKGROUND.length))
        : null,
    reaches: inFolder(BACKGROUND_DIRECTORY),
  },
  ...FILE_COLUMNS.map(spec => ({
    table: spec.table,
    column: snake(spec.column),
    key: 'workspace_id',
    owns: named(spec.directory),
    reaches: inFolder(spec.directory),
  })),
];

const SCHEDULED_EXPORTS = 'scheduled-exports';

/** What deleting a workspace may remove, read before the delete. */
export type OwnedFiles = { files: string[]; exportSchedules: string[]; folders: string[] };

/**
 * The files named by the workspace and by the past versions opened from it,
 * which the database cascade deletes along with it. Read before the delete:
 * afterwards nothing names them.
 */
export async function ownedFiles(query: Query, workspaceId: string): Promise<OwnedFiles> {
  const opened = await query(
    `SELECT w.id FROM workspaces w JOIN workspace_versions v ON v.id = w.version_id
      WHERE v.workspace_id = $1`,
    [workspaceId],
  );
  const ids = [workspaceId, ...opened.map(row => String(row.id))];
  const files = new Set<string>();
  for (const ref of REFERENCES) {
    const named = ref.list ? `unnest(${ref.column})` : ref.column;
    const rows = await query(
      `SELECT DISTINCT ${named} AS value FROM ${ref.table} WHERE ${ref.key} = ANY($1::uuid[])`,
      [ids],
    );
    for (const { value } of rows) {
      const file = typeof value === 'string' ? ref.owns(value) : null;
      if (file) files.add(file);
    }
  }
  const schedules = await query(
    'SELECT id FROM custom_table_export_schedules WHERE workspace_id = ANY($1::uuid[])',
    [ids],
  );
  return {
    files: [...files],
    exportSchedules: schedules.map(row => String(row.id)),
    folders: [...ids.map(reportsDirOf), ...(await backupFolders(query, ids))],
  };
}

/**
 * Its local backup archives: `<BACKUP_LOCAL_ROOT>/<prefix>-<workspace id>`
 * (backup-destination.service), for today's prefix and the default one an
 * earlier setting may have used. Archives sent to a remote destination
 * (WebDAV) are the owner's to remove there.
 */
async function backupFolders(query: Query, ids: string[]): Promise<string[]> {
  const root = process.env.BACKUP_LOCAL_ROOT;
  if (!root) return [];
  const rows = await query(
    'SELECT workspace_id, destination_path FROM backup_configurations WHERE workspace_id = ANY($1::uuid[])',
    [ids],
  );
  const folders = new Set(ids.map(id => `${APP_SLUG}-backups-${id}`));
  for (const row of rows) {
    const prefix = String(row.destination_path ?? '');
    if (/^[a-zA-Z0-9_-]+$/.test(prefix)) folders.add(`${prefix}-${String(row.workspace_id)}`);
  }
  return [...folders].map(folder => path.join(path.resolve(root), folder));
}

/**
 * The owned files nothing names any more, asked after the cascade has run:
 * whatever still reaches one belongs to another workspace (a version copy or
 * a demo copy of the same file), soft-deleted rows included, and it stays.
 * Rows are matched by the file they reach, not their text: any value with the
 * same base name is read and resolved, so no other spelling of a path is missed.
 */
export async function orphanedFiles(query: Query, owned: OwnedFiles): Promise<string[]> {
  if (!owned.files.length) return [];
  const names = [...new Set(owned.files.map(file => path.basename(file)))];
  const kept = new Set<string>();
  for (const ref of REFERENCES) {
    const sql = ref.list
      ? `SELECT DISTINCT v AS value FROM ${ref.table} t, unnest(t.${ref.column}) v
          WHERE regexp_replace(v, '^.*/', '') = ANY($1::text[])`
      : `SELECT DISTINCT ${ref.column} AS value FROM ${ref.table}
          WHERE regexp_replace(${ref.column}, '^.*/', '') = ANY($1::text[])`;
    for (const { value } of await query(sql, [names])) {
      const file = typeof value === 'string' ? ref.reaches(value) : null;
      if (file) kept.add(file);
    }
  }
  return owned.files.filter(file => !kept.has(file));
}

/** Every file a scheduled export wrote: `<schedule id>-<date>.<format>`, past ones too. */
export async function exportFiles(exportSchedules: string[]): Promise<string[]> {
  if (!exportSchedules.length) return [];
  const directory = path.join(resolveUploadsDir(), SCHEDULED_EXPORTS);
  const names = await fs.readdir(directory).catch(() => [] as string[]);
  return names
    .filter(name => exportSchedules.some(id => name.startsWith(`${id}-`)))
    .map(name => path.join(directory, name));
}

/**
 * Removes one file a deleted workspace owned: only a regular file (not a
 * folder, not a link) inside the uploads directory. A value that resolves to
 * a folder (a background of ".") or outside uploads is skipped, so the loop
 * stays safe whatever options a later change gives the removal.
 */
export async function removeStoredFile(file: string): Promise<boolean> {
  const inside = resolveInUploadsDir(file);
  if (!inside || inside === path.resolve(resolveUploadsDir())) return false;
  const stat = await fs.lstat(inside).catch(() => null);
  if (!stat?.isFile()) return false;
  await fs.rm(inside, { force: true });
  return true;
}
