/**
 * Integration test — deleting a workspace deletes every file it owns, against
 * a real Postgres (#642).
 *
 * The database cascade removes the rows that name the files; the subscriber
 * reads the names first and removes the files after the commit. A file
 * another workspace still names (a version copy or a demo copy of the same
 * photo) stays.
 */
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Client } from 'pg';
import { DataSource } from 'typeorm';

import { APP_SLUG } from '../../src/common/brand';
import * as entityIndex from '../../src/entities';
import { User, Workspace } from '../../src/entities';
import { WorkspaceFilesRemovalSubscriber } from '../../src/modules/workspaces/workspace-files-removal.subscriber';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_workspace_delete_files_${process.pid}`;

function scratchUrl(database: string): string {
  const url = new URL(BASE_URL);
  url.pathname = `/${database}`;
  return url.toString();
}

const ENTITIES = Object.values(entityIndex).filter(
  (value): value is Function => typeof value === 'function',
);

/** Loaded through Vite: TypeORM's glob loader would bypass the test transform. */
function loadMigrations(): Function[] {
  const modules = import.meta.glob<Record<string, unknown>>('../../src/migrations/*.ts', {
    eager: true,
  });
  return Object.keys(modules)
    .sort()
    .flatMap(file =>
      Object.values(modules[file]).filter(
        (value): value is Function => typeof value === 'function',
      ),
    );
}

describe('deleting a workspace deletes its files (real Postgres)', () => {
  vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

  let dataSource: DataSource;
  let uploads: string;
  let previousUploads: string | undefined;
  let owner: User;

  const sql = (text: string, params: unknown[] = []) => dataSource.query(text, params);
  /** Writes a file under the uploads directory and answers its full path. */
  const file = (relative: string, contents = 'ACME Store') => {
    const full = path.join(uploads, relative);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, contents);
    return full;
  };
  const workspace = async (name: string, kind = 'standard', versionId: string | null = null) => {
    const [{ id }] = await sql(
      `INSERT INTO workspaces (name, currency, owner_id, kind, version_id)
       VALUES ($1, 'EUR', $2, $3, $4) RETURNING id`,
      [name, owner.id, kind, versionId],
    );
    return id as string;
  };
  const statement = (workspaceId: string, filePath: string) =>
    sql(
      `INSERT INTO statements (workspace_id, user_id, file_name, file_path, file_type, file_size, file_hash, bank_name, currency, status)
       VALUES ($1, $2, 'scan.jpg', $3, 'image', 10, $4, 'other', 'EUR', 'completed') RETURNING id`,
      [workspaceId, owner.id, filePath, randomUUID()],
    );
  const receipt = (workspaceId: string, paths: string[], trashed = false) =>
    sql(
      `INSERT INTO receipts (workspace_id, user_id, subject, sender, received_at, attachment_paths, deleted_at)
       VALUES ($1, $2, 'ACME Store', 'camera-scan', now(), $3, ${trashed ? 'now()' : 'NULL'})`,
      [workspaceId, owner.id, paths],
    );
  const goal = (workspaceId: string, cover: string) =>
    sql(
      `INSERT INTO goals (workspace_id, name, target_amount, currency, cover_file)
       VALUES ($1, 'Trip', 100, 'EUR', $2)`,
      [workspaceId, cover],
    );

  beforeAll(async () => {
    uploads = fs.mkdtempSync(path.join(os.tmpdir(), 'workspace-delete-it-'));
    previousUploads = process.env.UPLOADS_DIR;
    process.env.UPLOADS_DIR = uploads;
    process.env.VERSIONS_ROOT = path.join(uploads, 'versions');

    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.query(`CREATE DATABASE ${SCRATCH_DB}`);
    await admin.end();

    dataSource = new DataSource({
      type: 'postgres',
      url: scratchUrl(SCRATCH_DB),
      entities: ENTITIES,
      migrations: loadMigrations(),
      synchronize: false,
      logging: false,
    });
    await dataSource.initialize();
    await dataSource.runMigrations();
    new WorkspaceFilesRemovalSubscriber(dataSource);

    const [{ id: home }] = await sql(
      "INSERT INTO workspaces (name, currency) VALUES ('Home', 'EUR') RETURNING id",
    );
    owner = await dataSource.getRepository(User).save(
      dataSource.getRepository(User).create({
        email: 'member-1@example.com',
        passwordHash: 'x',
        name: 'Member One',
        workspaceId: home,
      }),
    );
  });

  afterAll(async () => {
    if (previousUploads === undefined) delete process.env.UPLOADS_DIR;
    else process.env.UPLOADS_DIR = previousUploads;
    fs.rmSync(uploads, { recursive: true, force: true });
    await dataSource?.destroy();
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  });

  it('removes every kind of file it owns and keeps what another workspace names', async () => {
    const deleted = await workspace('ACME Store');
    const other = await workspace('ACME demo copy');

    // A scan: one photo, named by a statement and its receipt.
    const scan = file('scan-1.jpg');
    await statement(deleted, scan);
    await receipt(deleted, [scan]);
    const receiptOnly = file('receipt-1.jpg');
    await receipt(deleted, [receiptOnly]);
    // A receipt in the trash keeps its photo until it is purged: deleting the workspace removes it.
    const trashedOnly = file('trashed-1.jpg');
    await receipt(deleted, [trashedOnly], true);
    // And a photo a trashed receipt of another workspace still names stays.
    const trashedShared = file('trashed-shared-1.jpg');
    await receipt(deleted, [trashedShared]);
    await receipt(other, [trashedShared], true);
    // A demo copy still shows this photo.
    const shared = file('shared-1.jpg');
    await receipt(deleted, [shared]);
    await receipt(other, [shared]);

    const cover = file('goal-covers/own.jpg');
    await goal(deleted, 'own.jpg');
    const sharedCover = file('goal-covers/shared.jpg');
    await goal(deleted, 'shared.jpg');
    await goal(other, 'shared.jpg');

    const background = file('workspace-backgrounds/lake.jpg');
    await sql('UPDATE workspaces SET background_image = $1 WHERE id = $2', [
      '/uploads/workspace-backgrounds/lake.jpg',
      deleted,
    ]);

    const [{ id: transactionId }] = await sql(
      `INSERT INTO transactions (workspace_id, transaction_date, counterparty_name, payment_purpose, currency, transaction_type, amount, debit, is_verified)
       VALUES ($1, '2026-10-02', 'ACME Store', 'Wireless Buds', 'EUR', 'expense', 42.5, 42.5, true) RETURNING id`,
      [deleted],
    );
    const attachment = file('transaction-attachments/invoice-1.pdf');
    await sql(
      `INSERT INTO transaction_attachments (workspace_id, transaction_id, file_name, stored_file_name, mime_type, file_size)
       VALUES ($1, $2, 'invoice.pdf', 'invoice-1.pdf', 'application/pdf', 10)`,
      [deleted, transactionId],
    );

    const report = file('reports/report-1.pdf');
    await sql(
      `INSERT INTO report_history (workspace_id, user_id, template_id, template_name, date_from, date_to, format, file_path)
       VALUES ($1, $2, 'pnl', 'Profit and loss', '2026-10-01', '2026-10-31', 'pdf', $3)`,
      [deleted, owner.id, report],
    );

    const [{ id: tableId }] = await sql(
      `INSERT INTO custom_tables (workspace_id, user_id, name) VALUES ($1, $2, 'Wireless Buds') RETURNING id`,
      [deleted, owner.id],
    );
    const [{ id: scheduleId }] = await sql(
      `INSERT INTO custom_table_export_schedules (workspace_id, table_id) VALUES ($1, $2) RETURNING id`,
      [deleted, tableId],
    );
    const pastExport = file(`scheduled-exports/${scheduleId}-2026-10-01.xlsx`);
    const lastExport = file(`scheduled-exports/${scheduleId}-2026-11-01.xlsx`);
    await sql('UPDATE custom_table_export_schedules SET last_file_path = $1 WHERE id = $2', [
      lastExport,
      scheduleId,
    ]);

    // A past version opened from it: its own copy of the scan goes too.
    const [{ id: versionId }] = await sql(
      `INSERT INTO workspace_versions (workspace_id, trigger, status) VALUES ($1, 'manual', 'ready') RETURNING id`,
      [deleted],
    );
    const opened = await workspace('ACME Store — 2026-10-01', 'version', versionId);
    const openedCopy = file('restored-1-scan.jpg');
    await statement(opened, openedCopy);
    const versionBlob = file(`versions/${deleted}/blobs/ab/blob`);

    const removed = [
      scan,
      receiptOnly,
      trashedOnly,
      cover,
      background,
      attachment,
      report,
      pastExport,
      lastExport,
      openedCopy,
      versionBlob,
    ];
    const kept = [shared, sharedCover, trashedShared];

    const repository = dataSource.getRepository(Workspace);
    await repository.remove(await repository.findOneByOrFail({ id: deleted }));

    await vi.waitFor(() => {
      expect(removed.filter(entry => fs.existsSync(entry))).toEqual([]);
    });
    expect(kept.filter(entry => !fs.existsSync(entry))).toEqual([]);
    expect(await sql('SELECT id FROM workspaces WHERE id = ANY($1)', [[deleted, opened]])).toEqual([]);
  });

  it("never removes another workspace's file named in a twisted shape (A1)", async () => {
    const victim = await workspace('Member Two');
    const name = `${randomUUID()}.jpg`;
    const victimFile = file(`workspace-backgrounds/${name}`, 'Member Two lake');
    await sql('UPDATE workspaces SET background_image = $1 WHERE id = $2', [
      `/uploads/workspace-backgrounds/${name}`,
      victim,
    ]);
    // Shapes that reach the victim's file by its base name, set through the API.
    const repository = dataSource.getRepository(Workspace);
    for (const twisted of [
      `/uploads/workspace-backgrounds/x/${name}`,
      `/uploads/workspace-backgrounds//${name}`,
    ]) {
      const attacker = await workspace('ACME Store');
      await sql('UPDATE workspaces SET background_image = $1 WHERE id = $2', [twisted, attacker]);
      await repository.remove(await repository.findOneByOrFail({ id: attacker }));
    }
    // And one whose own row stands in a name that is not canonical, with the victim's row gone.
    await sql('UPDATE workspaces SET background_image = NULL WHERE id = $1', [victim]);
    const attacker = await workspace('ACME Store');
    await sql('UPDATE workspaces SET background_image = $1 WHERE id = $2', [
      `/uploads/workspace-backgrounds/x/${name}`,
      attacker,
    ]);
    await repository.remove(await repository.findOneByOrFail({ id: attacker }));

    await new Promise(resolve => setTimeout(resolve, 300));
    expect(fs.existsSync(victimFile)).toBe(true);
  });

  it('leaves every file in place when the delete rolls back', async () => {
    const kept = await workspace('ACME Store');
    const scan = file(`rollback-${randomUUID()}.jpg`);
    await statement(kept, scan);

    await dataSource
      .transaction(async manager => {
        const repository = manager.getRepository(Workspace);
        await repository.remove(await repository.findOneByOrFail({ id: kept }));
        // Long enough for a removal that did not wait for the commit to run.
        await new Promise(resolve => setTimeout(resolve, 200));
        throw new Error('rolled back');
      })
      .catch(() => undefined);
    await new Promise(resolve => setTimeout(resolve, 500));

    expect(fs.existsSync(scan)).toBe(true);
    expect(await sql('SELECT id FROM workspaces WHERE id = $1', [kept])).toHaveLength(1);
  });

  it('removes its local backup folders and its reports folder, and no one else\'s', async () => {
    const backups = path.join(uploads, 'backups-root');
    process.env.BACKUP_LOCAL_ROOT = backups;
    const deleted = await workspace('ACME Store');
    const other = await workspace('Member Two');
    await sql(
      `INSERT INTO backup_configurations (workspace_id, destination_kind, destination_path, encrypted_data_key, password_envelope)
       VALUES ($1, 'local', 'nightly', 'key', '{}')`,
      [deleted],
    );
    const archive = (folder: string) => {
      const full = path.join(backups, folder, 'backup-2026-11-01.zip');
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, 'ACME archive');
      return path.dirname(full);
    };
    // The folder of today's setting and the default one an earlier setting used.
    const named = archive(`nightly-${deleted}`);
    const byDefault = archive(`${APP_SLUG}-backups-${deleted}`);
    const others = archive(`${APP_SLUG}-backups-${other}`);
    // A report the history no longer names still sits in the workspace's folder.
    const reports = path.dirname(file(`reports/${deleted}/stray.pdf`));
    const otherReports = path.dirname(file(`reports/${other}/kept.pdf`));

    const repository = dataSource.getRepository(Workspace);
    await repository.remove(await repository.findOneByOrFail({ id: deleted }));

    await vi.waitFor(() => {
      expect([named, byDefault, reports].filter(entry => fs.existsSync(entry))).toEqual([]);
    });
    expect([others, otherReports].filter(entry => !fs.existsSync(entry))).toEqual([]);
    delete process.env.BACKUP_LOCAL_ROOT;
  });
});
