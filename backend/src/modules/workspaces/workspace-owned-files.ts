import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { resolveInUploadsDir, resolveUploadsDir } from '../../common/utils/uploads.util';
import { FILE_COLUMNS, snake } from '../backups/backup-file-columns';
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
  file: (value: string) => string | null;
};

const inUploads = (value: string) => resolveInUploadsDir(value);
const inFolder = (directory: string) => (value: string) =>
  path.join(resolveUploadsDir(), directory, path.basename(value));

/**
 * Every column that names a file a workspace owns (#642). Documents name a
 * full path; the rest a file name in a folder of their own. FILE_COLUMNS is
 * the list backups use, so a picture column added there is removed here too.
 */
const REFERENCES: Reference[] = [
  { table: 'statements', column: 'file_path', key: 'workspace_id', file: inUploads },
  {
    table: 'receipts',
    column: 'attachment_paths',
    key: 'workspace_id',
    list: true,
    file: inUploads,
  },
  { table: 'report_history', column: 'file_path', key: 'workspace_id', file: inUploads },
  {
    table: 'transaction_attachments',
    column: 'stored_file_name',
    key: 'workspace_id',
    file: inFolder(ATTACHMENTS_SUBDIR),
  },
  {
    table: 'workspaces',
    column: 'background_image',
    key: 'id',
    // A built-in background is not a file.
    file: value =>
      value.startsWith(`${BACKGROUND_URL_PREFIX}/`) ? inFolder(BACKGROUND_DIRECTORY)(value) : null,
  },
  ...FILE_COLUMNS.map(spec => ({
    table: spec.table,
    column: snake(spec.column),
    key: 'workspace_id',
    file: inFolder(spec.directory),
  })),
];

const SCHEDULED_EXPORTS = 'scheduled-exports';

/** What deleting a workspace may remove, read before the delete. */
export type OwnedFiles = { values: string[]; files: string[]; exportSchedules: string[] };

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
  const values = new Set<string>();
  const files = new Set<string>();
  for (const ref of REFERENCES) {
    const named = ref.list ? `unnest(${ref.column})` : ref.column;
    const rows = await query(
      `SELECT DISTINCT ${named} AS value FROM ${ref.table} WHERE ${ref.key} = ANY($1::uuid[])`,
      [ids],
    );
    for (const { value } of rows) {
      const file = typeof value === 'string' ? ref.file(value) : null;
      if (!file) continue;
      values.add(value as string);
      files.add(file);
    }
  }
  const schedules = await query(
    'SELECT id FROM custom_table_export_schedules WHERE workspace_id = ANY($1::uuid[])',
    [ids],
  );
  return {
    values: [...values],
    files: [...files],
    exportSchedules: schedules.map(row => String(row.id)),
  };
}

/**
 * The owned files nothing names any more, asked after the cascade has run:
 * whatever still names one belongs to another workspace (a version copy or a
 * demo copy of the same file), soft-deleted rows included, and it stays.
 */
export async function orphanedFiles(query: Query, owned: OwnedFiles): Promise<string[]> {
  if (!owned.values.length) return [];
  const kept = new Set<string>();
  for (const ref of REFERENCES) {
    const sql = ref.list
      ? `SELECT DISTINCT unnest(${ref.column}) AS value FROM ${ref.table} WHERE ${ref.column} && $1::text[]`
      : `SELECT DISTINCT ${ref.column} AS value FROM ${ref.table} WHERE ${ref.column} = ANY($1::text[])`;
    for (const { value } of await query(sql, [owned.values])) {
      const file = typeof value === 'string' ? ref.file(value) : null;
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
