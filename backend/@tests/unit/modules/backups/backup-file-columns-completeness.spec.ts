import * as fs from 'node:fs';
import * as path from 'node:path';
import { getMetadataArgsStorage } from 'typeorm';
import { beforeAll, describe, expect, it } from 'vitest';
import { FILE_COLUMNS } from '../../../../src/modules/backups/backup-file-columns';

/** A column whose name says it may hold a stored file; sizes, hashes, types and bytes do not. */
const LOOKS_LIKE_A_FILE = /file|photo|image|logo|cover|picture|path|blob|avatar|attachment|refs/i;
const NOT_A_NAME = /(Hash|Size|Type|Data|At|Preset|Attribution|SourceUrl|ById)$/;

/** Stored files that have code of their own for backups, copies and deletes. */
const HANDLED_ELSEWHERE = [
  'statements.filePath', // statement documents
  'receipts.attachmentPaths', // receipt photos
  'transaction_attachments.storedFileName', // backup-attachment-files
  'workspaces.backgroundImage', // backup-background
  'report_history.filePath', // a generated report, made again on demand
  'custom_table_export_schedules.lastFilePath', // a generated export
  'workspace_versions.payloadBlob', // the version blob store
  'workspace_versions.fileRefs', // the version blob store
  'backup_configurations.destinationPath', // where backups are written
  'backup_runs.destinationFile', // a backup's own archive
  'users.avatarUrl', // the person's picture, not workspace data
];

/** Columns that match the name but never point at a file on disk. */
const NOT_STORED = [
  'statements.fileName', // the name the uploaded file had
  'file_versions.fileName',
  'import_batches.fileName',
  'import_sessions.fileName',
  'report_history.fileName',
  'transaction_attachments.fileName',
  'custom_table_export_schedules.lastFileName',
  'import_batches.createdRefs', // row ids
  'import_batches.updatedRefs',
  'users.twoFactorRecoveryCodes', // "re-cover-y"
];

/**
 * Every column that names a stored file is either carried by FILE_COLUMNS or
 * handled on purpose elsewhere (#677): a new one added and forgotten fails
 * here, before a backup silently leaves its files behind.
 */
describe('FILE_COLUMNS completeness', () => {
  let candidates: string[];

  beforeAll(async () => {
    const directory = path.join(__dirname, '../../../../src/entities');
    for (const file of fs.readdirSync(directory).filter(name => name.endsWith('.entity.ts'))) {
      await import(path.join(directory, file));
    }
    const storage = getMetadataArgsStorage();
    candidates = storage.columns
      .filter(
        column => LOOKS_LIKE_A_FILE.test(column.propertyName) && !NOT_A_NAME.test(column.propertyName),
      )
      .map(column => {
        const table = storage.tables.find(entry => entry.target === column.target);
        return `${table?.name}.${column.propertyName}`;
      });
  });

  it('lists every column that names a stored file', () => {
    const listed = FILE_COLUMNS.map(spec => `${spec.table}.${spec.column}`);
    const known = new Set([...listed, ...HANDLED_ELSEWHERE, ...NOT_STORED]);

    expect(candidates.filter(key => !known.has(key))).toEqual([]);
  });

  it('names only columns that exist', () => {
    const listed = FILE_COLUMNS.map(spec => `${spec.table}.${spec.column}`);

    expect([...listed, ...HANDLED_ELSEWHERE, ...NOT_STORED].filter(key => !candidates.includes(key))).toEqual([]);
  });

  it('carries metal lot photos', () => {
    expect(FILE_COLUMNS.map(spec => `${spec.table}.${spec.column}`)).toContain(
      'investment_holdings.photoFile',
    );
  });
});
