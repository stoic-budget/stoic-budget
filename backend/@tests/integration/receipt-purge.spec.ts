/**
 * Integration test — a receipt in the trash deleted for good (#649, step 3).
 *
 * The row goes (its tags with it), the files go after the commit and only when
 * no other row names them, and the trail keeps nothing about the receipt. The
 * nightly purge takes the expired ones in batches, each on its own.
 */
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Client } from 'pg';
import { DataSource, type Repository } from 'typeorm';

import * as entityIndex from '../../src/entities';
import {
  BankName,
  FileType,
  Receipt,
  ReceiptSource,
  ReceiptStatus,
  Statement,
  StatementStatus,
  Tag,
  User,
  Workspace,
} from '../../src/entities';
import { AuditService } from '../../src/modules/audit/audit.service';
import { AuditDescriptionService } from '../../src/modules/audit/description/audit-description.service';
import { RollbackService } from '../../src/modules/audit/rollback/rollback.service';
import { ReceiptPurgeService } from '../../src/modules/receipts/services/receipt-purge.service';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_receipt_purge_${process.pid}`;

function scratchUrl(database: string): string {
  const url = new URL(BASE_URL);
  url.pathname = `/${database}`;
  return url.toString();
}

async function onServer(sql: string): Promise<void> {
  const admin = new Client({ connectionString: scratchUrl('postgres') });
  await admin.connect();
  await admin.query(sql);
  await admin.end();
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

const DAY = 24 * 60 * 60 * 1000;

describe('purging a trashed receipt (real Postgres)', () => {
  vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

  let dataSource: DataSource;
  let receiptRepo: Repository<Receipt>;
  let purger: ReceiptPurgeService;
  let uploads: string;
  let previousUploads: string | undefined;
  let workspaceId: string;
  let otherWorkspaceId: string;
  let userId: string;

  const file = (name: string) => {
    const full = path.join(uploads, `${randomUUID()}-${name}`);
    fs.writeFileSync(full, 'ACME Store photo');
    return full;
  };

  /** A receipt in the trash since `daysAgo` days. */
  const trashed = async (paths: string[] = [], daysAgo = 1, fields: Partial<Receipt> = {}) => {
    const saved = await receiptRepo.save(
      receiptRepo.create({
        userId,
        workspaceId,
        source: ReceiptSource.UPLOAD,
        subject: 'Your ACME Store receipt',
        sender: 'shop@example.com',
        receivedAt: new Date('2026-11-10'),
        status: ReceiptStatus.APPROVED,
        parsedData: { vendor: 'ACME Store', amount: 25, currency: 'EUR', date: '2026-11-10' },
        attachmentPaths: paths,
        ...fields,
      }),
    );
    await receiptRepo.update({ id: saved.id }, { deletedAt: new Date(Date.now() - daysAgo * DAY) });
    return saved.id;
  };

  const gone = async (id: string) =>
    (await receiptRepo.findOne({ where: { id }, withDeleted: true })) === null;
  const sql = (text: string, params: unknown[] = []) => dataSource.query(text, params);

  beforeAll(async () => {
    uploads = fs.mkdtempSync(path.join(os.tmpdir(), 'receipt-purge-it-'));
    previousUploads = process.env.UPLOADS_DIR;
    process.env.UPLOADS_DIR = uploads;
    await onServer(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await onServer(`CREATE DATABASE ${SCRATCH_DB}`);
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

    const moduleRef = await Test.createTestingModule({
      providers: [
        ReceiptPurgeService,
        AuditService,
        RollbackService,
        AuditDescriptionService,
        { provide: EventEmitter2, useValue: { emit: vi.fn(), emitAsync: vi.fn(async () => []) } },
        ...ENTITIES.map(entity => ({
          provide: getRepositoryToken(entity),
          useValue: dataSource.getRepository(entity),
        })),
      ],
    }).compile();
    purger = moduleRef.get(ReceiptPurgeService);
    receiptRepo = dataSource.getRepository(Receipt);

    const workspaces = dataSource.getRepository(Workspace);
    workspaceId = (await workspaces.save({ name: 'Receipts WS', currency: 'EUR' })).id;
    otherWorkspaceId = (await workspaces.save({ name: 'Other WS', currency: 'EUR' })).id;
    userId = (
      await dataSource.getRepository(User).save(
        dataSource.getRepository(User).create({
          email: `member-${randomUUID()}@example.com`,
          passwordHash: 'x',
          name: 'Member One',
          workspaceId,
        }),
      )
    ).id;
  });

  afterAll(async () => {
    await dataSource?.destroy();
    await onServer(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    if (previousUploads === undefined) delete process.env.UPLOADS_DIR;
    else process.env.UPLOADS_DIR = previousUploads;
    fs.rmSync(uploads, { recursive: true, force: true });
  });

  it('deletes the row with its tags and its unreferenced file, and keeps the rest', async () => {
    const own = file('own.jpg');
    const shared = file('shared.jpg');
    const scan = file('scan.jpg');
    const id = await trashed([own, shared, scan]);
    // A live receipt names `shared`; a scan's statement (in the trash) names `scan`.
    await trashed([shared], 1);
    await dataSource.getRepository(Statement).save(
      dataSource.getRepository(Statement).create({
        userId,
        workspaceId,
        fileName: 'scan.jpg',
        filePath: scan,
        fileType: FileType.IMAGE,
        fileSize: 1,
        fileHash: randomUUID(),
        bankName: BankName.OTHER,
        status: StatementStatus.COMPLETED,
        currency: 'EUR',
      } as never),
    );
    const tag = await dataSource.getRepository(Tag).save({ workspaceId, name: 'Trip', color: '#888888' });
    await sql('INSERT INTO receipt_tags (receipt_id, tag_id) VALUES ($1, $2)', [id, tag.id]);

    await purger.purge(id, workspaceId, userId);

    expect(await gone(id)).toBe(true);
    expect(await sql('SELECT 1 FROM receipt_tags WHERE receipt_id = $1', [id])).toEqual([]);
    expect(fs.existsSync(own)).toBe(false);
    expect(fs.existsSync(shared)).toBe(true);
    expect(fs.existsSync(scan)).toBe(true);
  });

  it.each([
    ['a ".." in the path', (dir: string, name: string) => `${dir}/sub/../${name}`],
    ['a doubled separator', (dir: string, name: string) => `${dir}//${name}`],
    ['a "." step', (dir: string, name: string) => `${dir}/./${name}`],
    ['a trailing slash', (dir: string, name: string) => `${dir}/${name}/`],
  ])('keeps a file another row names with %s', async (_label, spell) => {
    const name = `${randomUUID()}-spelled.jpg`;
    const real = path.join(uploads, name);
    fs.writeFileSync(real, 'ACME Store photo');
    const id = await trashed([real]);
    const live = await receiptRepo.save(
      receiptRepo.create({
        userId,
        workspaceId,
        source: ReceiptSource.UPLOAD,
        subject: 'Live',
        sender: 'x@example.com',
        receivedAt: new Date('2026-11-10'),
        status: ReceiptStatus.PARSED,
        attachmentPaths: [spell(uploads, name)],
      }),
    );

    await purger.purge(id, workspaceId, userId);
    expect(fs.existsSync(real)).toBe(true);

    // Once the other row has let go of it too, the next purge takes the file.
    const last = await trashed([real]);
    await receiptRepo.update({ id: live.id }, { attachmentPaths: [] });
    await purger.purge(last, workspaceId, userId);
    expect(fs.existsSync(real)).toBe(false);
  });

  it('does not purge a receipt a restore works on, empties around it, and purges it once the claim is stale', async () => {
    const id = await trashed();
    await sql('UPDATE receipts SET restoring_at = now() WHERE id = $1', [id]);

    await expect(purger.purge(id, workspaceId, userId)).rejects.toMatchObject({
      status: 409,
      response: { code: 'RECEIPT_RESTORE_IN_PROGRESS' },
    });
    await purger.purgeAll(workspaceId, userId);
    await purger.purgeExpired(new Date());
    expect(await gone(id)).toBe(false);

    await sql("UPDATE receipts SET restoring_at = now() - interval '11 minutes' WHERE id = $1", [id]);
    await purger.purge(id, workspaceId, userId);
    expect(await gone(id)).toBe(true);
  });

  it("keeps a file a statement names with a '..' spelling", async () => {
    const name = `${randomUUID()}-scan.jpg`;
    const real = path.join(uploads, name);
    fs.writeFileSync(real, 'ACME Store photo');
    const id = await trashed([real]);
    await dataSource.getRepository(Statement).save(
      dataSource.getRepository(Statement).create({
        userId,
        workspaceId,
        fileName: 'scan.jpg',
        filePath: `${uploads}/sub/../${name}`,
        fileType: FileType.IMAGE,
        fileSize: 1,
        fileHash: randomUUID(),
        bankName: BankName.OTHER,
        status: StatementStatus.COMPLETED,
        currency: 'EUR',
      } as never),
    );

    await purger.purge(id, workspaceId, userId);

    expect(fs.existsSync(real)).toBe(true);
  });

  it('writes a trail entry that cannot be undone and says nothing about the receipt', async () => {
    const id = await trashed([file('trail.jpg')]);

    await purger.purge(id, workspaceId, userId);

    const events = await sql(
      `SELECT action, is_undoable, diff, meta, description FROM audit_events WHERE entity_id = $1`,
      [id],
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ action: 'delete', is_undoable: false, diff: null });
    expect(events[0].meta).toMatchObject({ source: 'permanent', filesRemoved: 1 });
    expect(JSON.stringify(events[0])).not.toMatch(/ACME|shop@example|25/);
  });

  it('keeps the files when the database step fails', async () => {
    const kept = file('kept.jpg');
    const id = await trashed([kept]);
    await sql(`CREATE OR REPLACE FUNCTION fail_purge_fn() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'purge injected'; END $$ LANGUAGE plpgsql`);
    await sql('CREATE TRIGGER fail_purge BEFORE DELETE ON receipts FOR EACH ROW EXECUTE FUNCTION fail_purge_fn()');
    try {
      await expect(purger.purge(id, workspaceId, userId)).rejects.toThrow(/injected/);
    } finally {
      await sql('DROP TRIGGER fail_purge ON receipts');
    }

    expect(fs.existsSync(kept)).toBe(true);
    expect((await receiptRepo.findOneOrFail({ where: { id }, withDeleted: true })).deletedAt).not.toBeNull();
    expect(await sql('SELECT 1 FROM audit_events WHERE entity_id = $1', [id])).toEqual([]);
  });

  it('refuses a receipt that is not in the trash, and leaves it alone', async () => {
    const live = await receiptRepo.save(
      receiptRepo.create({
        userId,
        workspaceId,
        source: ReceiptSource.UPLOAD,
        subject: 'Live',
        sender: 'x@example.com',
        receivedAt: new Date('2026-11-10'),
        status: ReceiptStatus.PARSED,
        attachmentPaths: [file('live.jpg')],
      }),
    );

    await expect(purger.purge(live.id, workspaceId, userId)).rejects.toMatchObject({
      status: 409,
      response: { code: 'RECEIPT_NOT_IN_TRASH' },
    });

    expect(await receiptRepo.findOneBy({ id: live.id })).not.toBeNull();
    expect(fs.existsSync(live.attachmentPaths[0])).toBe(true);
  });

  it('is a clean 404 the second time, and when two purges arrive together only one goes', async () => {
    const id = await trashed([file('twice.jpg')]);
    const settled = await Promise.allSettled([
      purger.purge(id, workspaceId, userId),
      purger.purge(id, workspaceId, userId),
    ]);

    expect(settled.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect((settled.find(result => result.status === 'rejected') as PromiseRejectedResult).reason).toMatchObject({ status: 404 });
    expect(await sql(`SELECT 1 FROM audit_events WHERE entity_id = $1 AND action = 'delete'`, [id])).toHaveLength(1);
    await expect(purger.purge(id, workspaceId, userId)).rejects.toMatchObject({ status: 404 });
  });

  it("does not reach into another workspace's trash", async () => {
    const mine = file('mine.jpg');
    const id = await trashed([mine]);

    await expect(purger.purge(id, otherWorkspaceId, userId)).rejects.toMatchObject({ status: 404 });
    expect(await purger.purgeAll(otherWorkspaceId, userId)).toBe(0);

    expect(await gone(id)).toBe(false);
    expect(fs.existsSync(mine)).toBe(true);
  });

  it('empties this workspace\'s trash and nothing live', async () => {
    const a = await trashed([file('a.jpg')]);
    const b = await trashed([file('b.jpg')]);
    const live = await receiptRepo.save(
      receiptRepo.create({
        userId,
        workspaceId,
        source: ReceiptSource.UPLOAD,
        subject: 'Still here',
        sender: 'x@example.com',
        receivedAt: new Date('2026-11-10'),
        status: ReceiptStatus.PARSED,
      }),
    );
    const before = await receiptRepo.count({ where: { workspaceId }, withDeleted: true });
    const inTrash = (await receiptRepo.count({ where: { workspaceId }, withDeleted: true })) - (await receiptRepo.countBy({ workspaceId }));

    const purged = await purger.purgeAll(workspaceId, userId);

    expect(purged).toBe(inTrash);
    expect(await gone(a)).toBe(true);
    expect(await gone(b)).toBe(true);
    expect(await receiptRepo.findOneBy({ id: live.id })).not.toBeNull();
    expect(await receiptRepo.count({ where: { workspaceId }, withDeleted: true })).toBe(before - inTrash);
  });

  describe('the nightly purge', () => {
    it('takes only the receipts trashed before the cutoff, in batches, whatever their number', async () => {
      await purger.purgeAll(workspaceId, userId);
      await sql(
        `INSERT INTO receipts (workspace_id, user_id, source, subject, sender, received_at, status, deleted_at)
         SELECT $1, $2, 'upload', 'Old ' || n, 's@example.com', now(), 'approved', now() - interval '40 days'
           FROM generate_series(1, 230) n`,
        [workspaceId, userId],
      );
      const young = await trashed([], 5);
      const live = await receiptRepo.save(
        receiptRepo.create({
          userId,
          workspaceId,
          source: ReceiptSource.UPLOAD,
          subject: 'Live',
          sender: 'x@example.com',
          receivedAt: new Date('2026-11-10'),
          status: ReceiptStatus.PARSED,
        }),
      );

      const purged = await purger.purgeExpired(new Date(Date.now() - 30 * DAY));

      expect(purged).toBe(230);
      expect(await gone(young)).toBe(false);
      expect(await receiptRepo.findOneBy({ id: live.id })).not.toBeNull();
      expect(await purger.purgeExpired(new Date(Date.now() - 30 * DAY))).toBe(0);
    });

    it('skips one that fails and still purges the rest, without looping on it', async () => {
      const bad = await trashed([], 40);
      const good = await trashed([file('good.jpg')], 40);
      await sql(`CREATE OR REPLACE FUNCTION fail_one_fn() RETURNS trigger AS $$ BEGIN IF OLD.id = '${bad}' THEN RAISE EXCEPTION 'one injected'; END IF; RETURN OLD; END $$ LANGUAGE plpgsql`);
      await sql('CREATE TRIGGER fail_one BEFORE DELETE ON receipts FOR EACH ROW EXECUTE FUNCTION fail_one_fn()');
      try {
        const purged = await purger.purgeExpired(new Date(Date.now() - 30 * DAY));
        expect(purged).toBe(1);
      } finally {
        await sql('DROP TRIGGER fail_one ON receipts');
      }

      expect(await gone(good)).toBe(true);
      expect(await gone(bad)).toBe(false);
    });

    it("leaves a past version's trash as it was, and tolerates a scan statement purged first", async () => {
      const [{ id: versionWs }] = await sql(
        `INSERT INTO workspaces (name, currency, kind) VALUES ('Past copy', 'EUR', 'version') RETURNING id`,
      );
      const copy = await receiptRepo.save(
        receiptRepo.create({
          userId,
          workspaceId: versionWs,
          source: ReceiptSource.UPLOAD,
          subject: 'Copy',
          sender: 'x@example.com',
          receivedAt: new Date('2026-11-10'),
          status: ReceiptStatus.APPROVED,
        }),
      );
      await receiptRepo.update({ id: copy.id }, { deletedAt: new Date(Date.now() - 60 * DAY) });
      // The scan's statement was purged first (same day): its photo is gone already.
      const photo = path.join(uploads, `${randomUUID()}-scan.jpg`);
      const scanReceipt = await trashed([photo], 40);

      await purger.purgeExpired(new Date(Date.now() - 30 * DAY));

      expect(await gone(copy.id)).toBe(false);
      expect(await gone(scanReceipt)).toBe(true);
    });
  });
});
