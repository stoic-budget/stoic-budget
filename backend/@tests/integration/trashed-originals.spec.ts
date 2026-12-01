/**
 * Integration test — a statement whose rows others copy, moved to the trash.
 *
 * Statement A (January) and statement B overlap: B's rows are flagged as
 * copies of A's. A in the trash counts nowhere, so B's copies count in its
 * place while it is there, and A's rows hold no fingerprint a later upload
 * would be flagged against. Restored, A takes its place back and the rows
 * that counted instead are its copies again. Uploads and entity imports never
 * take a row in the trash for an original, also one trashed before rows were
 * set aside on the way in.
 *
 * The database is a scratch database created next to DATABASE_URL and dropped
 * afterwards, so the developer's dev data is never touched.
 */
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { DataSource, In, type Repository } from 'typeorm';

import * as entityIndex from '../../src/entities';
import {
  BankName,
  FileType,
  Statement,
  StatementStatus,
  Transaction,
  TransactionType,
  User,
  Workspace,
  WorkspaceMember,
} from '../../src/entities';
import { generateTransactionFingerprint } from '../../src/common/utils/fingerprint.util';
import { splitDuplicates } from '../../src/modules/entity-imports/helpers/import-duplicates';
import { flagFingerprintDuplicates } from '../../src/modules/parsing/helpers/fingerprint-duplicates.helper';
import { StatementTrashService } from '../../src/modules/statements/statement-trash.service';
import { takeBackStatementRows } from '../../src/modules/transactions/helpers/take-back-rows';
import { unmarkDuplicate } from '../../src/modules/transactions/helpers/unmark-duplicate';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_trashed_originals_${process.pid}`;
const HOOK_TIMEOUT = 180_000;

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

const ACCOUNT = 'ACT-1';
const dinner = { payee: 'ACME Bistro - Dinner', amount: 40, day: '2026-01-12' };
const groceries = { payee: 'ACME Store - Groceries', amount: 60, day: '2026-01-20' };

describe('a statement whose rows are copied elsewhere, in the trash (real Postgres)', () => {
  vi.setConfig({ testTimeout: 60_000 });

  let dataSource: DataSource;
  let txRepo: Repository<Transaction>;
  let statements: Repository<Statement>;
  let trash: StatementTrashService;
  let workspaceId: string;
  let userId: string;

  const fingerprintOf = (row: typeof dinner) =>
    generateTransactionFingerprint({
      workspaceId,
      accountNumber: ACCOUNT,
      date: row.day,
      amount: row.amount,
      currency: 'EUR',
      direction: 'debit',
      merchant: row.payee,
    });

  const statement = (fileName: string) =>
    statements.save(
      statements.create({
        userId,
        workspaceId,
        fileName,
        filePath: `/tmp/${randomUUID()}.csv`,
        fileType: FileType.CSV,
        fileSize: 1,
        fileHash: randomUUID(),
        bankName: BankName.OTHER,
        status: StatementStatus.COMPLETED,
        accountNumber: ACCOUNT,
        currency: 'EUR',
      }),
    );

  const row = (statementId: string, of: typeof dinner, fields: Partial<Transaction> = {}) =>
    txRepo.create({
      workspaceId,
      statementId,
      transactionDate: of.day as unknown as Date,
      counterpartyName: of.payee,
      paymentPurpose: 'Card payment',
      currency: 'EUR',
      transactionType: TransactionType.EXPENSE,
      amount: of.amount,
      debit: of.amount,
      credit: null,
      isVerified: true,
      isDuplicate: false,
      fingerprint: fingerprintOf(of),
      ...fields,
    });

  /** What January shows as spent: counted rows of statements not in the trash. */
  const spent = async () =>
    Number(
      (
        await txRepo.query(
          `SELECT COALESCE(SUM(t.debit), 0) AS total FROM transactions t
             LEFT JOIN statements s ON s.id = t.statement_id
            WHERE t.workspace_id = $1 AND t.is_duplicate = false AND s.deleted_at IS NULL`,
          [workspaceId],
        )
      )[0].total,
    );

  const reload = (id: string) => txRepo.findOneByOrFail({ id, workspaceId });

  /** A new statement's rows, flagged and saved in one transaction as the pipeline does. */
  const upload = (into: Statement, rows: Transaction[]) =>
    dataSource.transaction(async manager => {
      const flagged = await flagFingerprintDuplicates(manager, rows, into, () => {});
      await manager.save(Transaction, rows);
      return flagged;
    });

  /** A (January) and B, whose rows copy A's: one word for word, one worded differently. */
  const overlapping = async () => {
    const a = await statement('january.csv');
    const b = await statement('january-february.csv');
    const [a1, a2] = await txRepo.save([row(a.id, dinner), row(a.id, groceries)]);
    const [b1, b2] = await txRepo.save([
      row(b.id, dinner, { isDuplicate: true, duplicateOfId: a1.id }),
      row(b.id, groceries, {
        counterpartyName: 'ACME STORE GROCERIES',
        fingerprint: 'other-wording',
        isDuplicate: true,
        duplicateOfId: a2.id,
        duplicateConfidence: 0.91,
        duplicateMatchType: 'fuzzy',
      }),
    ]);
    return { a, b, a1, a2, b1, b2 };
  };

  beforeAll(async () => {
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
    txRepo = dataSource.getRepository(Transaction);
    statements = dataSource.getRepository(Statement);
    trash = new StatementTrashService(
      statements,
      txRepo,
      dataSource.getRepository(WorkspaceMember),
      {} as never,
      { del: async () => undefined } as never,
      { createEvent: async () => undefined } as never,
    );

    workspaceId = (
      await dataSource.getRepository(Workspace).save({ name: 'Trash WS', currency: 'EUR' })
    ).id;
    const users = dataSource.getRepository(User);
    userId = (
      await users.save(
        users.create({
          email: `member-${randomUUID()}@example.com`,
          passwordHash: 'x',
          name: 'Member One',
          workspaceId,
        }),
      )
    ).id;
  }, HOOK_TIMEOUT);

  afterAll(async () => {
    await dataSource?.destroy();
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  }, HOOK_TIMEOUT);

  beforeEach(async () => {
    await txRepo.query('UPDATE transactions SET tax_locked = false');
    await txRepo.query('DELETE FROM transactions');
    await txRepo.query('DELETE FROM statements');
  });

  it('tells how many rows elsewhere would count in place of its rows', async () => {
    const { a, b } = await overlapping();

    expect(await trash.copiesElsewhere(a.id, [], workspaceId)).toEqual({ copies: 2 });
    expect(await trash.copiesElsewhere(b.id, [], workspaceId)).toEqual({ copies: 0 });
    // Trashed together, B's copies count nowhere either.
    expect(await trash.copiesElsewhere(a.id, [b.id], workspaceId)).toEqual({ copies: 0 });
  });

  it("counts the copies while the original's statement is in the trash", async () => {
    const { a, b1, b2 } = await overlapping();
    expect(await spent()).toBe(100);

    await trash.trash(a, userId, workspaceId);

    expect(await spent()).toBe(100);
    expect(await reload(b1.id)).toMatchObject({ isDuplicate: false, duplicateOfId: null });
    expect(await reload(b2.id)).toMatchObject({ isDuplicate: false, duplicateOfId: null });
  });

  it('gives the original its place back on restore, the copies copies again', async () => {
    const { a, a1, a2, b1, b2 } = await overlapping();
    await trash.trash(a, userId, workspaceId);

    await trash.restore(a.id, userId, workspaceId);

    expect(await spent()).toBe(100);
    expect(await reload(a1.id)).toMatchObject({ isDuplicate: false, fingerprint: a1.fingerprint });
    expect(await reload(a2.id)).toMatchObject({ isDuplicate: false, duplicateMatchType: null });
    expect(await reload(b1.id)).toMatchObject({ isDuplicate: true, duplicateOfId: a1.id });
    expect(await reload(b2.id)).toMatchObject({
      isDuplicate: true,
      duplicateOfId: a2.id,
      duplicateMatchType: 'fuzzy',
    });
    expect(Number((await reload(b2.id)).duplicateConfidence)).toBe(0.91);
  });

  it('leaves the copies counted when the trashed statement is deleted for good', async () => {
    const { a, b1, b2 } = await overlapping();
    await trash.trash(a, userId, workspaceId);

    await trash.permanentDelete(a.id, userId, workspaceId, { fromTrash: true });

    expect(await spent()).toBe(100);
    expect(await reload(b1.id)).toMatchObject({ isDuplicate: false });
    expect(await reload(b2.id)).toMatchObject({ isDuplicate: false });
  });

  /** The statement as stored now, to hand to `trash` again. */
  const fresh = (of: Statement) => statements.findOneByOrFail({ id: of.id });

  describe('both overlapping statements through the trash and back', () => {
    for (const order of ['abab', 'abba', 'baab', 'baba']) {
      it(`trash ${order.slice(0, 2)}, restore ${order.slice(2)}: each payment counts once`, async () => {
        const rows = await overlapping();
        const of = { a: rows.a, b: rows.b } as Record<string, Statement>;
        for (const key of order.slice(0, 2)) await trash.trash(await fresh(of[key]), userId, workspaceId);
        expect(await spent()).toBe(0);
        for (const key of order.slice(2)) await trash.restore(of[key].id, userId, workspaceId);

        expect(await spent()).toBe(100);
        // A, the original, holds its place; B's rows are its copies again.
        expect(await reload(rows.a2.id)).toMatchObject({ isDuplicate: false });
        expect(await reload(rows.b2.id)).toMatchObject({
          isDuplicate: true,
          duplicateOfId: rows.a2.id,
          duplicateMatchType: 'fuzzy',
        });
      });
    }

    it('restored in one go (bulk restore): each payment counts once', async () => {
      const { a, b } = await overlapping();
      await trash.trash(a, userId, workspaceId);
      await trash.trash(await fresh(b), userId, workspaceId);

      await dataSource.transaction(async manager => {
        await manager.getRepository(Statement).update({ id: In([a.id, b.id]) }, { deletedAt: null });
        await takeBackStatementRows(manager, workspaceId, [b.id, a.id]);
      });

      expect(await spent()).toBe(100);
    });
  });

  it('counts the copies of a statement restored while their original is still in the trash', async () => {
    const { a, b, a1, b1 } = await overlapping();
    await trash.trash(b, userId, workspaceId);
    await trash.trash(a, userId, workspaceId);

    await trash.restore(b.id, userId, workspaceId);
    expect(await spent()).toBe(100);

    await trash.restore(a.id, userId, workspaceId);
    expect(await spent()).toBe(100);
    expect(await reload(b1.id)).toMatchObject({ isDuplicate: true, duplicateOfId: a1.id });
  });

  it('counts a copy whose original went to the trash after it (a chain)', async () => {
    const a = await statement('a.csv');
    const b = await statement('b.csv');
    const o = await txRepo.save(row(b.id, dinner));
    const x = await txRepo.save(row(a.id, dinner, { isDuplicate: true, duplicateOfId: o.id }));
    await trash.trash(a, userId, workspaceId);
    await trash.trash(b, userId, workspaceId);

    await trash.restore(a.id, userId, workspaceId);
    expect(await spent()).toBe(40);

    await trash.restore(b.id, userId, workspaceId);
    expect(await spent()).toBe(40);
    expect(await reload(x.id)).toMatchObject({ isDuplicate: true, duplicateOfId: o.id });
  });

  it('never makes a copy in a trashed statement count', async () => {
    const { a, b, a1, b1 } = await overlapping();
    await trash.trash(b, userId, workspaceId);

    await trash.trash(a, userId, workspaceId);

    expect(await spent()).toBe(0);
    expect(await reload(b1.id)).toMatchObject({ isDuplicate: true, duplicateOfId: a1.id });
  });

  it('puts things back as they were when a live row already held the copy', async () => {
    const a = await statement('a.csv');
    const b = await statement('b.csv');
    const d = await statement('d.csv');
    const a1 = await txRepo.save(row(a.id, dinner, { fingerprint: 'a-wording' }));
    await txRepo.save(
      row(b.id, dinner, { isDuplicate: true, duplicateOfId: a1.id, duplicateMatchType: 'fuzzy' }),
    );
    const d1 = await txRepo.save(row(d.id, dinner));
    expect(await spent()).toBe(80);

    await trash.trash(a, userId, workspaceId);
    expect(await spent()).toBe(40);
    await trash.restore(a.id, userId, workspaceId);

    expect(await spent()).toBe(80);
    expect(await reload(d1.id)).toMatchObject({ isDuplicate: false });
  });

  it('does not hide a copy behind a row trashed before this change', async () => {
    const z = await statement('z.csv');
    const a = await statement('a.csv');
    const b = await statement('b.csv');
    await txRepo.save(row(z.id, dinner));
    await statements.update({ id: z.id }, { deletedAt: new Date() });
    const a1 = await txRepo.save(row(a.id, dinner, { fingerprint: 'a-wording' }));
    const b1 = await txRepo.save(
      row(b.id, dinner, { isDuplicate: true, duplicateOfId: a1.id, duplicateMatchType: 'fuzzy' }),
    );

    await trash.trash(a, userId, workspaceId);

    expect(await spent()).toBe(40);
    expect(await reload(b1.id)).toMatchObject({ isDuplicate: false });
  });

  it('refuses "not a duplicate" on a row of a statement in the trash', async () => {
    const { a, a1 } = await overlapping();
    await trash.trash(a, userId, workspaceId);

    await expect(unmarkDuplicate(txRepo, a1.id, workspaceId)).rejects.toMatchObject({ status: 409 });

    await trash.restore(a.id, userId, workspaceId);
    expect(await spent()).toBe(100);
  });

  it('does not flag a new upload as a copy of a row in the trash', async () => {
    const a = await statement('january.csv');
    await txRepo.save(row(a.id, dinner));
    await trash.trash(a, userId, workspaceId);
    const c = await statement('january-again.csv');

    const flagged = await upload(c, [row(c.id, dinner, { isVerified: false })]);

    expect(flagged).toBe(0);
    expect(await spent()).toBe(40);
  });

  it('makes the upload a copy again once the trashed original is restored', async () => {
    const a = await statement('january.csv');
    const a1 = await txRepo.save(row(a.id, dinner));
    await trash.trash(a, userId, workspaceId);
    const c = await statement('january-again.csv');
    const [c1] = [row(c.id, dinner, { isVerified: false })];
    await upload(c, [c1]);

    await trash.restore(a.id, userId, workspaceId);

    expect(await spent()).toBe(40);
    expect(await reload(a1.id)).toMatchObject({ isDuplicate: false });
    expect(await reload(c1.id)).toMatchObject({ isDuplicate: true, duplicateOfId: a1.id });
  });

  it('keeps a row on a filed return in its place; the restored row becomes its copy', async () => {
    const a = await statement('january.csv');
    const a1 = await txRepo.save(row(a.id, dinner));
    await trash.trash(a, userId, workspaceId);
    const c = await statement('january-again.csv');
    const [c1] = [row(c.id, dinner)];
    await upload(c, [c1]);
    await txRepo.update({ id: c1.id }, { taxAmount: 0, taxLocked: true });

    await trash.restore(a.id, userId, workspaceId);

    expect(await spent()).toBe(40);
    expect(await reload(c1.id)).toMatchObject({ isDuplicate: false });
    expect(await reload(a1.id)).toMatchObject({ isDuplicate: true, duplicateOfId: c1.id });
  });

  it('sets aside a row trashed before this change when an upload repeats it', async () => {
    const { a, a1, b1 } = await overlapping();
    // Trashed the old way: the statement only, its rows still hold their fingerprints.
    await statements.update({ id: a.id }, { deletedAt: new Date() });
    expect(await spent()).toBe(0);
    const c = await statement('january-again.csv');
    const [c1] = [row(c.id, dinner, { isVerified: false })];

    await upload(c, [c1]);

    // B's word-for-word copy counts again; the upload is its copy, not the trashed row's.
    expect(await reload(b1.id)).toMatchObject({ isDuplicate: false });
    expect(await reload(c1.id)).toMatchObject({ isDuplicate: true, duplicateOfId: b1.id });
    expect(await reload(a1.id)).toMatchObject({ isDuplicate: true });
  });

  it('does not skip an entity-imported row that only a trashed statement holds', async () => {
    const a = await statement('january.csv');
    const imported = {
      date: dinner.day,
      amount: dinner.amount,
      type: TransactionType.EXPENSE,
      merchant: dinner.payee,
      currency: 'EUR',
      fingerprint: '',
    };
    const fingerprint = generateTransactionFingerprint({
      workspaceId,
      accountNumber: '',
      date: dinner.day,
      amount: dinner.amount,
      currency: 'EUR',
      direction: 'debit',
      merchant: dinner.payee,
    });
    await txRepo.save(row(a.id, dinner, { fingerprint }));
    const ctx = { manager: dataSource.manager, workspaceId };

    expect((await splitDuplicates(ctx, [{ ...imported }], null)).duplicates).toHaveLength(1);
    await statements.update({ id: a.id }, { deletedAt: new Date() });
    expect((await splitDuplicates(ctx, [{ ...imported }], null)).fresh).toHaveLength(1);
  });
});
