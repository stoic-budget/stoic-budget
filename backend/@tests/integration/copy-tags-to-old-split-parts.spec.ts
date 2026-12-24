/**
 * Integration test — the migration that gives an old split's parts their tags, against a real Postgres.
 *
 * Before #1857 a split left the tags on part 0 alone (#1852). The migration copies them
 * onto the other parts of such a group, and only there: a group where another
 * part has tags was tagged by hand and stays as it is.
 */
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { DataSource, type Repository } from 'typeorm';

import * as entityIndex from '../../src/entities';
import {
  Tag,
  Transaction,
  TransactionType,
  User,
  Workspace,
  WorkspaceKind,
  WorkspaceMember,
} from '../../src/entities';
import { CopyTagsToOldSplitParts1796255000000 } from '../../src/migrations/1796255000000-CopyTagsToOldSplitParts';

const BASE_URL = process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_split_tags_${process.pid}`;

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

describe('CopyTagsToOldSplitParts migration (real Postgres)', () => {
  vi.setConfig({ testTimeout: 180_000 });

  let dataSource: DataSource;
  let txRepo: Repository<Transaction>;
  let workspaceId: string;
  /** Two members of the workspace, for rows and tags private to one of them. */
  let memberOne: string;
  let memberTwo: string;
  const migration = new CopyTagsToOldSplitParts1796255000000();

  const tag = async (
    name: string,
    inWorkspace = workspaceId,
    fields: Partial<Pick<Tag, 'ownerMemberId' | 'kind'>> = {},
  ) => (await dataSource.getRepository(Tag).save({ name, workspaceId: inWorkspace, ...fields })).id;

  /** Makes a row private to this member. */
  const privateTo = (transactionId: string, memberId: string) =>
    txRepo.update({ id: transactionId }, { isPrivate: true, ownerMemberId: memberId });

  const member = async (name: string): Promise<string> => {
    const user = await dataSource.getRepository(User).save(
      dataSource.getRepository(User).create({
        email: `${name}-${randomUUID()}@example.com`,
        passwordHash: 'x',
        name,
        workspaceId,
      }),
    );
    return (await dataSource.getRepository(WorkspaceMember).save({ workspaceId, userId: user.id }))
      .id;
  };

  /** A charge split into parts of these amounts, as rows: [part 0, part 1, …]. */
  const splitGroup = async (amounts: number[], inWorkspace = workspaceId): Promise<string[]> => {
    const splitGroupId = randomUUID();
    const ids: string[] = [];
    for (const [splitIndex, amount] of amounts.entries()) {
      const saved = await txRepo.save(
        txRepo.create({
          workspaceId: inWorkspace,
          transactionDate: new Date('2026-11-03'),
          counterpartyName: 'ACME Travel - Flights',
          paymentPurpose: 'Card payment',
          currency: 'EUR',
          transactionType: TransactionType.EXPENSE,
          amount,
          debit: amount,
          credit: null,
          splitGroupId,
          splitIndex,
        }),
      );
      ids.push(saved.id);
    }
    return ids;
  };

  const link = async (transactionId: string, tagIds: string[]) => {
    for (const tagId of tagIds) {
      await dataSource.query(
        'INSERT INTO transaction_tags (transaction_id, tag_id) VALUES ($1, $2)',
        [transactionId, tagId],
      );
    }
  };

  const tagsOf = async (transactionId: string): Promise<string[]> =>
    (
      await dataSource.query(
        'SELECT tag_id FROM transaction_tags WHERE transaction_id = $1 ORDER BY tag_id',
        [transactionId],
      )
    ).map((row: { tag_id: string }) => row.tag_id);

  const run = async (step: 'up' | 'down') => {
    const runner = dataSource.createQueryRunner();
    try {
      await migration[step](runner);
    } finally {
      await runner.release();
    }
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
    workspaceId = (
      await dataSource.getRepository(Workspace).save({ name: 'Split tags WS', currency: 'EUR' })
    ).id;
    memberOne = await member('Member One');
    memberTwo = await member('Member Two');
  });

  afterAll(async () => {
    await dataSource?.destroy();
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  });

  beforeEach(async () => {
    await txRepo.query('DELETE FROM transactions');
    await txRepo.query('DELETE FROM tags');
    await txRepo.query('DELETE FROM transaction_data_fixes');
  });

  it("copies part 0's tags onto the other parts of an old split, once", async () => {
    const trip = await tag('Trip');
    const work = await tag('Work');
    const [first, second, third] = await splitGroup([60, 40, 20]);
    await link(first, [trip, work]);

    await run('up');

    const both = [trip, work].sort();
    expect(await tagsOf(first)).toEqual(both);
    expect(await tagsOf(second)).toEqual(both);
    expect(await tagsOf(third)).toEqual(both);

    // A second run finds nothing left to do and logs nothing more.
    await run('up');
    const [{ count }] = await dataSource.query(
      'SELECT COUNT(*)::int AS count FROM transaction_data_fixes WHERE migration = $1',
      [migration.name],
    );
    expect(count).toBe(4);
  });

  it('does not copy a tag created after the split: it was never on the row that was split', async () => {
    const trip = await tag('Trip');
    const [first, second] = await splitGroup([80, 40]);
    const business = await tag('Business');
    await link(first, [trip, business]);

    await run('up');

    expect(await tagsOf(second)).toEqual([trip]);
  });

  it("leaves an app import's split alone: its parts were written at once, not split from part 0", async () => {
    const trip = await tag('Trip');
    const [first, second] = await splitGroup([30, 12.25]);
    // An import writes every part in one database transaction: one created_at.
    await dataSource.query(
      'UPDATE transactions SET created_at = (SELECT created_at FROM transactions WHERE id = $1) WHERE id = $2',
      [first, second],
    );
    await link(first, [trip]);

    await run('up');

    expect(await tagsOf(second)).toEqual([]);
  });

  it('leaves a group alone when only a later part has tags: tagged by hand, not by the old split', async () => {
    const trip = await tag('Trip');
    const [first, second] = await splitGroup([80, 40]);
    await link(second, [trip]);

    await run('up');

    expect(await tagsOf(first)).toEqual([]);
    expect(await tagsOf(second)).toEqual([trip]);
  });

  it('leaves a group alone when two parts already have tags', async () => {
    const trip = await tag('Trip');
    const work = await tag('Work');
    const [first, second, third] = await splitGroup([60, 40, 20]);
    await link(first, [trip]);
    await link(second, [work]);

    await run('up');

    expect(await tagsOf(first)).toEqual([trip]);
    expect(await tagsOf(second)).toEqual([work]);
    expect(await tagsOf(third)).toEqual([]);
  });

  it("copies a member's private tag between parts private to that member", async () => {
    const mine = await tag('Mine', workspaceId, { ownerMemberId: memberOne });
    const [first, second] = await splitGroup([80, 40]);
    await privateTo(first, memberOne);
    await privateTo(second, memberOne);
    await link(first, [mine]);

    await run('up');

    expect(await tagsOf(second)).toEqual([mine]);
  });

  it('does not copy the tags of a private part 0 onto a part the household reads', async () => {
    const trip = await tag('Trip');
    const mine = await tag('Mine', workspaceId, { ownerMemberId: memberOne });
    const [first, second, third] = await splitGroup([60, 40, 20]);
    // Part 0 was made private after the split and tagged; part 1 is shared,
    // part 2 private to another member.
    await privateTo(first, memberOne);
    await privateTo(third, memberTwo);
    await link(first, [trip, mine]);

    await run('up');

    expect(await tagsOf(second)).toEqual([]);
    expect(await tagsOf(third)).toEqual([]);
  });

  it("does not put a shared part 0's habit onto a part another member keeps private", async () => {
    const habit = await tag('No takeaway', workspaceId, { kind: 'habit', ownerMemberId: memberOne });
    const [first, second, third] = await splitGroup([60, 40, 20]);
    await privateTo(third, memberTwo);
    await link(first, [habit]);

    await run('up');

    // The shared part gets it; the row only Member Two reads does not.
    expect(await tagsOf(second)).toEqual([habit]);
    expect(await tagsOf(third)).toEqual([]);
  });

  it("never copies a tag of another workspace that part 0 carries", async () => {
    const other = (
      await dataSource.getRepository(Workspace).save({ name: 'Other WS', currency: 'EUR' })
    ).id;
    const foreign = await tag('Foreign', other);
    const [first, second] = await splitGroup([80, 40]);
    await link(first, [foreign]);

    await run('up');

    expect(await tagsOf(second)).toEqual([]);
  });

  it('leaves a past version of a workspace as it was', async () => {
    const version = (
      await dataSource
        .getRepository(Workspace)
        .save({ name: 'Version', currency: 'EUR', kind: WorkspaceKind.VERSION })
    ).id;
    const trip = await tag('Trip', version);
    const [first, second] = await splitGroup([80, 40], version);
    await link(first, [trip]);

    await run('up');

    expect(await tagsOf(second)).toEqual([]);
  });

  it('down takes out exactly the links it wrote', async () => {
    const trip = await tag('Trip');
    const [first, second] = await splitGroup([80, 40]);
    await link(first, [trip]);
    const [keptFirst, keptSecond] = await splitGroup([70, 50]);
    await link(keptFirst, [trip]);
    await link(keptSecond, [trip]);

    await run('up');
    await run('down');

    expect(await tagsOf(first)).toEqual([trip]);
    expect(await tagsOf(second)).toEqual([]);
    expect(await tagsOf(keptFirst)).toEqual([trip]);
    expect(await tagsOf(keptSecond)).toEqual([trip]);
    const [{ count }] = await dataSource.query(
      'SELECT COUNT(*)::int AS count FROM transaction_data_fixes WHERE migration = $1',
      [migration.name],
    );
    expect(count).toBe(0);
  });
});
