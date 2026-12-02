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
import { Logger } from '@nestjs/common';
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
import { flagStatementLookAlikes } from '../../src/modules/parsing/helpers/cross-statement-repeats.helper';
import { flagFingerprintDuplicates } from '../../src/modules/parsing/helpers/fingerprint-duplicates.helper';
import { recordRepairRun, repairTrashedCopies } from '../../src/modules/statements/trashed-copies-repair';
import { StatementTrashService } from '../../src/modules/statements/statement-trash.service';
import { takeBackStatementRows } from '../../src/modules/transactions/helpers/take-back-rows';
import { CrossStatementDeduplicationService } from '../../src/modules/transactions/services/cross-statement-deduplication.service';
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

  describe('three overlapping statements', () => {
    const coffee = { payee: 'ACME Cafe - Coffee', amount: 5, day: '2026-01-15' };
    const fee = { payee: 'ACME Bank - Fee', amount: 3, day: '2026-01-25' };
    type Name = 'A' | 'B' | 'C';
    type World = { ids: Record<Name, string>; paymentOf: Map<string, string> };

    /** Payments repeated over A, B, C (and one booked by hand), word for word or not. */
    const world = async (): Promise<World> => {
      await txRepo.query('DELETE FROM transactions');
      await txRepo.query('DELETE FROM statements');
      const [a, b, c] = [await statement('a.csv'), await statement('b.csv'), await statement('c.csv')];
      const paymentOf = new Map<string, string>();
      const put = async (payment: string, draft: Transaction) => {
        const saved = await txRepo.save(draft);
        paymentOf.set(saved.id, payment);
        return saved;
      };
      const fuzzy = (original: Transaction, fingerprint: string) => ({
        fingerprint,
        isDuplicate: true,
        duplicateOfId: original.id,
        duplicateMatchType: 'fuzzy',
        duplicateConfidence: 0.9,
      });
      const a1 = await put('dinner', row(a.id, dinner));
      await put('dinner', row(b.id, dinner, fuzzy(a1, 'b-dinner')));
      await put('dinner', row(c.id, dinner, { isDuplicate: true, duplicateOfId: a1.id }));
      const b2 = await put('groceries', row(b.id, groceries, { fingerprint: 'b-groceries' }));
      await put('groceries', row(a.id, groceries, fuzzy(b2, 'a-groceries')));
      await put('groceries', row(c.id, groceries, fuzzy(b2, 'c-groceries')));
      const c3 = await put('coffee', row(c.id, coffee, { fingerprint: 'coffee' }));
      await put('coffee', row(a.id, coffee, { fingerprint: 'coffee', isDuplicate: true, duplicateOfId: c3.id }));
      const m = await put('fee', row(a.id, fee, { statementId: null, fingerprint: 'fee' }));
      await put('fee', row(a.id, fee, { fingerprint: 'fee', isDuplicate: true, duplicateOfId: m.id }));
      await put('fee', row(b.id, fee, fuzzy(m, 'b-fee')));
      return { ids: { A: a.id, B: b.id, C: c.id }, paymentOf };
    };

    /** Each payment counts once while any of its rows is live (or in no statement), else never. */
    const miscounted = async ({ paymentOf }: World) => {
      const rows = (await txRepo.query(
        `SELECT t.id, t.is_duplicate AS copy, (s.id IS NULL OR s.deleted_at IS NULL) AS live
           FROM transactions t LEFT JOIN statements s ON s.id = t.statement_id
          WHERE t.workspace_id = $1`,
        [workspaceId],
      )) as Array<{ id: string; copy: boolean; live: boolean }>;
      return [...new Set(paymentOf.values())].filter(payment => {
        const mine = rows.filter(found => paymentOf.get(found.id) === payment);
        const counted = mine.filter(found => found.live && !found.copy).length;
        return counted !== (mine.some(found => found.live) ? 1 : 0);
      });
    };

    /** Runs `steps` ("trash A", "restore B", "purge C"), checking after each; answers the first miscount. */
    const play = async (steps: string[]) => {
      const w = await world();
      for (const [index, step] of steps.entries()) {
        const [verb, name] = step.split(' ') as [string, Name];
        if (verb === 'upload') {
          // The same days exported again, through the exact pass and the look-alike pass.
          const d = await statement(`${name}.csv`);
          const rows = [row(d.id, dinner, { isVerified: false }), row(d.id, groceries, { isVerified: false })];
          await upload(d, rows);
          await flagStatementLookAlikes(new CrossStatementDeduplicationService(txRepo), txRepo, d, new Logger('test'));
          (w.ids as Record<string, string>)[name] = d.id;
          w.paymentOf.set(rows[0].id, 'dinner');
          w.paymentOf.set(rows[1].id, 'groceries');
          const wrong = await miscounted(w);
          if (wrong.length > 0) return `${steps.slice(0, index + 1).join(' > ')}: ${wrong.join(', ')}`;
          continue;
        }
        const id = w.ids[name];
        if (verb === 'trash') await trash.trash(await statements.findOneByOrFail({ id }), userId, workspaceId);
        else if (verb === 'restore') await trash.restore(id, userId, workspaceId);
        else await trash.permanentDelete(id, userId, workspaceId, { fromTrash: true });
        const wrong = await miscounted(w);
        if (wrong.length > 0) return `${steps.slice(0, index + 1).join(' > ')}: ${wrong.join(', ')}`;
      }
      return null;
    };

    const orders = (names: Name[]): Name[][] =>
      names.length <= 1
        ? [names]
        : names.flatMap(name => orders(names.filter(other => other !== name)).map(rest => [name, ...rest]));

    /** Every way to interleave each statement's own steps, in their order. */
    const interleavings = (lanes: string[][]): string[][] =>
      lanes.every(lane => lane.length === 0)
        ? [[]]
        : lanes.flatMap((lane, index) =>
            lane.length === 0
              ? []
              : interleavings(lanes.map((other, at) => (at === index ? other.slice(1) : other))).map(
                  rest => [lane[0], ...rest],
                ),
          );

    it('counts a payment once when only the statement trashed in between comes back', async () => {
      expect(await play(['trash A', 'trash B', 'trash C', 'restore B', 'restore C', 'restore A'])).toBeNull();
    });

    it('counts each payment once in every order of trash and restore', async () => {
      const lanes = (['A', 'B', 'C'] as Name[]).map(name => [`trash ${name}`, `restore ${name}`]);
      const failures: string[] = [];
      for (const steps of interleavings(lanes)) {
        const failure = await play(steps);
        if (failure) failures.push(failure);
      }
      expect(failures).toEqual([]);
    }, 600_000);

    it('counts each payment once in every order when one of them is deleted for good', async () => {
      const failures: string[] = [];
      for (const gone of ['A', 'B', 'C'] as Name[]) {
        const lanes = (['A', 'B', 'C'] as Name[]).map(name => [
          `trash ${name}`,
          name === gone ? `purge ${name}` : `restore ${name}`,
        ]);
        for (const steps of interleavings(lanes)) {
          const failure = await play(steps);
          if (failure) failures.push(failure);
        }
      }
      expect(failures).toEqual([]);
    }, 900_000);

    it('counts each payment once when a statement goes back to the trash after a restore', async () => {
      expect(
        await play(['trash B', 'trash C', 'trash A', 'restore B', 'restore C', 'trash B']),
      ).toBeNull();
      expect(
        await play([
          'trash A', 'trash C', 'trash B', 'restore B', 'trash B', 'restore A', 'restore C', 'trash A',
        ]),
      ).toBeNull();
    });

    it('counts each payment once over many mixed sequences (fixed seed)', async () => {
      let seed = 671;
      const next = () => {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        return seed / 0x7fffffff;
      };
      const failures: string[] = [];
      for (let run = 0; run < 60; run++) {
        const state: Record<Name, 'live' | 'trash' | 'gone'> = { A: 'live', B: 'live', C: 'live' };
        const steps: string[] = [];
        while (steps.length < 8) {
          const name = (['A', 'B', 'C'] as Name[])[Math.floor(next() * 3)];
          if (state[name] === 'gone') continue;
          const verb =
            state[name] === 'live' ? 'trash' : next() < 0.15 ? 'purge' : 'restore';
          state[name] = verb === 'trash' ? 'trash' : verb === 'purge' ? 'gone' : 'live';
          steps.push(`${verb} ${name}`);
          if (Object.values(state).every(value => value === 'gone')) break;
        }
        const failure = await play(steps);
        if (failure) failures.push(failure);
      }
      expect(failures).toEqual([]);
    }, 900_000);

    it('counts each payment once with exports of the same days uploaded in between', async () => {
      // V1 from the risk re-check: restore once hid look-alikes, leaving a copy of
      // a copy. Which copy stands in follows row ids, so it is played several times.
      const steps = [
        'upload D0', 'trash A', 'trash C', 'trash D0', 'restore C',
        'restore D0', 'trash D0', 'trash C', 'restore C', 'trash B',
      ];
      const failures: string[] = [];
      for (let run = 0; run < 12; run++) {
        const failure = await play(steps);
        if (failure) failures.push(failure);
      }
      expect(failures).toEqual([]);
    });

    // A differently worded export of the same days, uploaded while a statement
    // is in the trash, would count beside it once it is restored. Restore runs
    // the upload's look-alike check on the rows stored meanwhile.
    it('treats a re-worded export uploaded meanwhile as a copy when its statement is restored', async () => {
      const a = await statement('january.csv');
      const a1 = await txRepo.save(row(a.id, dinner));
      await trash.trash(a, userId, workspaceId);
      const d = await statement('january-reworded.csv');
      const d1 = row(d.id, dinner, {
        counterpartyName: 'ACME BISTRO DINNER',
        fingerprint: 'other-wording',
        isVerified: false,
      });
      await upload(d, [d1]);
      expect(await spent()).toBe(40);

      const result = await trash.restore(a.id, userId, workspaceId);

      expect(result).toMatchObject({ status: 'restored', copies: 1 });
      expect(await spent()).toBe(40);
      expect(await reload(a1.id)).toMatchObject({ isDuplicate: false });
      expect(await reload(d1.id)).toMatchObject({
        isDuplicate: true,
        duplicateOfId: a1.id,
        duplicateMatchType: expect.any(String),
      });
    });

    it('leaves a re-worded row stored before the trash as it was, and says no copies', async () => {
      const a = await statement('january.csv');
      const a1 = await txRepo.save(row(a.id, dinner));
      const d = await statement('january-reworded.csv');
      const d1 = await txRepo.save(
        row(d.id, dinner, {
          counterpartyName: 'ACME BISTRO DINNER',
          fingerprint: 'other-wording',
          isVerified: false,
        }),
      );
      await new Promise(resolve => setTimeout(resolve, 20));
      await trash.trash(a, userId, workspaceId);

      const result = await trash.restore(a.id, userId, workspaceId);

      // The two were both kept before (a "keep both"); the trash does not change that.
      expect(result).toMatchObject({ copies: 0 });
      expect(await reload(d1.id)).toMatchObject({ isDuplicate: false });
      expect(await reload(a1.id)).toMatchObject({ isDuplicate: false });
    });

    it('leaves a re-worded row on a filed return counted on restore', async () => {
      const a = await statement('january.csv');
      await txRepo.save(row(a.id, dinner));
      await trash.trash(a, userId, workspaceId);
      const d = await statement('january-reworded.csv');
      const d1 = row(d.id, dinner, {
        counterpartyName: 'ACME BISTRO DINNER',
        fingerprint: 'x',
        isVerified: false,
      });
      await upload(d, [d1]);
      await txRepo.update({ id: d1.id }, { taxAmount: 0, taxLocked: true });

      const result = await trash.restore(a.id, userId, workspaceId);

      expect(result).toMatchObject({ copies: 0 });
      expect(await reload(d1.id)).toMatchObject({ isDuplicate: false });
    });

    it('moves the copies of a re-worded row on to the restored row it copies', async () => {
      const a = await statement('january.csv');
      const a1 = await txRepo.save(row(a.id, dinner));
      await trash.trash(a, userId, workspaceId);
      const d = await statement('january-reworded.csv');
      const d1 = row(d.id, dinner, {
        counterpartyName: 'ACME BISTRO DINNER',
        fingerprint: 'x',
        isVerified: false,
      });
      await upload(d, [d1]);
      const e = await statement('january-third.csv');
      const e1 = await txRepo.save(
        row(e.id, dinner, { isDuplicate: true, duplicateOfId: d1.id, fingerprint: 'y' }),
      );

      await trash.restore(a.id, userId, workspaceId);

      expect(await reload(d1.id)).toMatchObject({ isDuplicate: true, duplicateOfId: a1.id });
      expect(await reload(e1.id)).toMatchObject({ isDuplicate: true, duplicateOfId: a1.id });
      expect(await spent()).toBe(40);
    });

    it('leaves a re-worded row the user already approved counted on restore', async () => {
      const a = await statement('january.csv');
      await txRepo.save(row(a.id, dinner));
      await trash.trash(a, userId, workspaceId);
      const d = await statement('january-reworded.csv');
      const d1 = row(d.id, dinner, {
        counterpartyName: 'ACME BISTRO DINNER',
        fingerprint: 'x',
        isVerified: true,
      });
      await upload(d, [d1]);

      const result = await trash.restore(a.id, userId, workspaceId);

      expect(result).toMatchObject({ copies: 0 });
      expect(await reload(d1.id)).toMatchObject({ isDuplicate: false });
    });

    it('waits for the look-alike lock an upload holds instead of deadlocking with it', async () => {
      const a = await statement('january.csv');
      await txRepo.save(row(a.id, dinner));
      await trash.trash(a, userId, workspaceId);
      const holder = new Client({ connectionString: scratchUrl(SCRATCH_DB) });
      await holder.connect();
      try {
        // As an upload's pass: the look-alike lock first, rows after.
        await holder.query('BEGIN');
        await holder.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
          `look-alikes:${workspaceId}`,
        ]);
        let done = false;
        const restoring = trash.restore(a.id, userId, workspaceId).finally(() => {
          done = true;
        });
        await new Promise(resolve => setTimeout(resolve, 400));
        expect(done).toBe(false);
        await holder.query('SELECT id FROM statements WHERE id = $1 FOR UPDATE', [a.id]);
        await holder.query('COMMIT');
        await expect(restoring).resolves.toMatchObject({ status: 'restored' });
      } finally {
        await holder.end();
      }
    });

    it.each([['A then C'], ['C then A'], ['both at once']])(
      'counts a re-worded copy once when its statement is in the trash too (%s)',
      async order => {
        const a = await statement('january.csv');
        await txRepo.save(row(a.id, dinner));
        await trash.trash(a, userId, workspaceId);
        const c = await statement('january-reworded.csv');
        const c1 = row(c.id, dinner, {
          counterpartyName: 'ACME BISTRO DINNER',
          fingerprint: 'x',
          isVerified: false,
        });
        await upload(c, [c1]);
        await trash.trash(await statements.findOneByOrFail({ id: c.id }), userId, workspaceId);
        const back = (id: string) =>
          trash.restore(id, userId, workspaceId);

        if (order === 'A then C') {
          await back(a.id);
          await back(c.id);
        } else if (order === 'C then A') {
          await back(c.id);
          await back(a.id);
        } else {
          const ids = [a.id, c.id];
          const trashedAt = new Map(ids.map(id => [id, new Date(Date.now() - 60_000)]));
          await dataSource.transaction(async manager => {
            await manager.getRepository(Statement).update({ id: In(ids) }, { deletedAt: null });
            await takeBackStatementRows(manager, workspaceId, ids, trashedAt);
          });
        }

        expect(await spent()).toBe(40);
      },
    );

    it('does not deadlock a repair, a restore and a trash running together', async () => {
      const failures: string[] = [];
      for (let round = 0; round < 6; round++) {
        const live = await statement(`live-${round}.csv`);
        await txRepo.save(row(live.id, groceries, { fingerprint: `live-${round}` }));
        const restoring = await statement(`restoring-${round}.csv`);
        await txRepo.save(row(restoring.id, dinner, { fingerprint: `restoring-${round}` }));
        await trash.trash(restoring, userId, workspaceId);
        const old = await statement(`old-${round}.csv`);
        await txRepo.save(row(old.id, dinner, { fingerprint: `old-${round}` }));
        await statements.update({ id: old.id }, { deletedAt: new Date() });

        const settled = await Promise.allSettled([
          repairTrashedCopies(dataSource, { dryRun: false, workspaceId }),
          trash.restore(restoring.id, userId, workspaceId),
          trash.trash(live, userId, workspaceId),
        ]);
        for (const result of settled) {
          if (result.status === 'rejected') failures.push(`round ${round}: ${String(result.reason)}`);
        }
      }
      expect(failures).toEqual([]);
    }, 120_000);

    it('counts each payment once when several come back in one go', async () => {
      const failures: string[] = [];
      for (const order of orders(['A', 'B', 'C'])) {
        for (const back of [['A'], ['B'], ['C'], ['A', 'B'], ['A', 'C'], ['B', 'C'], ['A', 'B', 'C']] as Name[][]) {
          const w = await world();
          for (const name of order) {
            await trash.trash(await statements.findOneByOrFail({ id: w.ids[name] }), userId, workspaceId);
          }
          const ids = back.map(name => w.ids[name]);
          await dataSource.transaction(async manager => {
            await manager.getRepository(Statement).update({ id: In(ids) }, { deletedAt: null });
            await takeBackStatementRows(manager, workspaceId, ids);
          });
          const wrong = await miscounted(w);
          if (wrong.length > 0) failures.push(`trash ${order} > restore ${back}: ${wrong.join(', ')}`);
        }
      }
      expect(failures).toEqual([]);
    }, 600_000);
  });

  it("makes an upload worded as a trashed row a copy of the row counting in that row's place", async () => {
    const { a, a2, b2 } = await overlapping();
    await trash.trash(a, userId, workspaceId);
    const d = await statement('january-again.csv');
    const d2 = row(d.id, groceries, { isVerified: false });

    await upload(d, [d2]);
    await flagStatementLookAlikes(
      new CrossStatementDeduplicationService(txRepo),
      txRepo,
      d,
      new Logger('test'),
    );

    expect(await spent()).toBe(100);
    expect(await reload(d2.id)).toMatchObject({ isDuplicate: true, duplicateOfId: b2.id });
    // Restored, A's row takes its place back and the upload copies it.
    await trash.restore(a.id, userId, workspaceId);
    expect(await spent()).toBe(100);
    expect(await reload(a2.id)).toMatchObject({ isDuplicate: false });
    expect(await reload(d2.id)).toMatchObject({ isDuplicate: true, duplicateOfId: a2.id });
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

  describe('repairing statements trashed before rows were set aside', () => {
    const repair = (options: { dryRun: boolean; workspaceId?: string }) =>
      repairTrashedCopies(dataSource, { workspaceId, ...options });

    /** January (A) and B's copies of it, A trashed the old way: its rows count nowhere, B's stay hidden. */
    const trashedTheOldWay = async () => {
      const world = await overlapping();
      await statements.update({ id: world.a.id }, { deletedAt: new Date() });
      return world;
    };

    it('shows what it would change in a dry run and writes nothing', async () => {
      const { a1, b1 } = await trashedTheOldWay();
      expect(await spent()).toBe(0);

      const result = await repair({ dryRun: true });

      expect(result[workspaceId]).toMatchObject({
        statements: 1,
        statementsToRepair: 1,
        rowsSetAside: 2,
        copiesCounting: 2,
        needsPerson: 0,
        failed: 0,
      });
      expect(await spent()).toBe(0);
      expect(await reload(a1.id)).toMatchObject({ isDuplicate: false });
      expect(await reload(b1.id)).toMatchObject({ isDuplicate: true });
    });

    it('counts the copies in place of the trashed rows, as trashing now does', async () => {
      const { a, a1, b1, b2 } = await trashedTheOldWay();

      const result = await repair({ dryRun: false });

      expect(result[workspaceId]).toMatchObject({ rowsSetAside: 2, copiesCounting: 2, failed: 0 });
      expect(await spent()).toBe(100);
      expect(await reload(a1.id)).toMatchObject({ isDuplicate: true });
      expect(await reload(b1.id)).toMatchObject({ isDuplicate: false, duplicateOfId: null });
      expect(await reload(b2.id)).toMatchObject({ isDuplicate: false, duplicateOfId: null });
      // And the statement comes back as one trashed after the change.
      await trash.restore(a.id, userId, workspaceId);
      expect(await spent()).toBe(100);
      expect(await reload(a1.id)).toMatchObject({ isDuplicate: false });
      expect(await reload(b1.id)).toMatchObject({ isDuplicate: true, duplicateOfId: a1.id });
    });

    it('changes nothing the second time', async () => {
      await trashedTheOldWay();
      await repair({ dryRun: false });

      const again = await repair({ dryRun: false });

      expect(again[workspaceId]).toMatchObject({
        statementsToRepair: 0,
        rowsSetAside: 0,
        copiesCounting: 0,
      });
      expect(await spent()).toBe(100);
    });

    it('leaves a statement with a row on a filed return whole, for a person to look at', async () => {
      const { a, a1, a2, b1 } = await trashedTheOldWay();
      await txRepo.update({ id: a1.id }, { taxAmount: 0, taxLocked: true });

      const other = await repair({ dryRun: false, workspaceId: randomUUID() });
      expect(other).toEqual({});
      const dry = await repair({ dryRun: true });
      expect(dry[workspaceId]).toMatchObject({ needsPerson: 1, rowsSetAside: 0, statementsToRepair: 0 });
      const result = await repair({ dryRun: false });

      expect(result[workspaceId]).toMatchObject({ needsPerson: 1, rowsSetAside: 0, statementsToRepair: 0 });
      // Nothing was touched: no payment is made to count nowhere by half a repair.
      expect(await reload(a1.id)).toMatchObject({ isDuplicate: false });
      expect(await reload(a2.id)).toMatchObject({ isDuplicate: false });
      expect(await reload(b1.id)).toMatchObject({ isDuplicate: true, duplicateOfId: a1.id });
      await trash.restore(a.id, userId, workspaceId);
      expect(await spent()).toBe(100);
    });

    it('writes no audit event when a real run changed nothing', async () => {
      const events = () =>
        dataSource.query(
          "SELECT COUNT(*)::int AS n FROM audit_events WHERE meta->>'operation' = 'repair_trashed_copies'",
        );
      await trashedTheOldWay();
      await recordRepairRun(dataSource, await repair({ dryRun: false }));
      const [first] = await events();
      await recordRepairRun(dataSource, await repair({ dryRun: false }));
      const [second] = await events();

      expect([first.n, second.n]).toEqual([1, 1]);
    });

    it('does not touch a statement that is not in the trash', async () => {
      const { a1 } = await overlapping();

      const result = await repair({ dryRun: false });

      expect(result).toEqual({});
      expect(await reload(a1.id)).toMatchObject({ isDuplicate: false });
    });
  });
});
