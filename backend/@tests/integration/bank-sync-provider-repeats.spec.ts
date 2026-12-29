/**
 * Integration test — two alike payments from bank sync, against a real Postgres.
 *
 * Two fares of the same amount, to the same payee, on the same day, have one
 * fingerprint. The bank gives each its own id, which a pull stores as the
 * document number (`<account>:<id>`): rows with two such ids are two payments,
 * however alike, and both count. The second takes the next occurrence of the
 * fingerprint, the one a statement printing both would give it. A row under
 * the same id, or a row from an uploaded statement, is still the same payment.
 */
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { DataSource, type Repository } from 'typeorm';

import {
  generateTransactionFingerprint,
  occurrenceFingerprint,
} from '../../src/common/utils/fingerprint.util';
import * as entityIndex from '../../src/entities';
import {
  BankName,
  FileType,
  Statement,
  StatementStatus,
  Transaction,
  TransactionType,
  User,
  Wallet,
  Workspace,
} from '../../src/entities';
import { ConfigService } from '@nestjs/config';
import { BankSyncDedupeService } from '../../src/modules/bank-sync/bank-sync-dedupe.service';
import { formatDay } from '../../src/contracts/money/day';
import { BankSyncPendingService } from '../../src/modules/bank-sync/bank-sync-pending.service';
import type { BankSyncTransaction } from '../../src/modules/bank-sync/bank-sync-provider.interface';
import { flagFingerprintDuplicates } from '../../src/modules/parsing/helpers/fingerprint-duplicates.helper';
import { ImportConfigService } from '../../src/modules/import/config/import.config';
import { IntelligentDeduplicationService } from '../../src/modules/parsing/services/intelligent-deduplication.service';
import type { TaxAssignmentService } from '../../src/modules/tax/tax-assignment.service';
import { ManualRowDuplicateService } from '../../src/modules/transactions/services/manual-row-duplicate.service';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_provider_repeats_${process.pid}`;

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
const DAY = '2026-03-10';
const fare = { payee: 'Example Transit - Fare', amount: 2.9, currency: 'EUR' };

describe('alike bank-sync payments with their own bank ids (real Postgres)', () => {
  let dataSource: DataSource;
  let txRepo: Repository<Transaction>;
  let pending: BankSyncPendingService;
  let workspaceId: string;
  let statement: Statement;
  let base: string;

  /** A stored row of the synced account. */
  const stored = (fields: Partial<Transaction>) =>
    txRepo.save(
      txRepo.create({
        workspaceId,
        statementId: statement.id,
        transactionDate: DAY as unknown as Date,
        counterpartyName: fare.payee,
        paymentPurpose: 'Card payment',
        currency: fare.currency,
        transactionType: TransactionType.EXPENSE,
        amount: fare.amount,
        debit: fare.amount,
        credit: null,
        isVerified: false,
        ...fields,
      }),
    );

  /** A row of the next pull's statement, as the parser hands it over: not saved yet. */
  const draft = (documentNumber: string | null) =>
    txRepo.create({
      workspaceId,
      statementId: statement.id,
      transactionDate: DAY as unknown as Date,
      counterpartyName: fare.payee,
      paymentPurpose: 'Card payment',
      currency: fare.currency,
      transactionType: TransactionType.EXPENSE,
      amount: fare.amount,
      debit: fare.amount,
      credit: null,
      isVerified: false,
      isDuplicate: false,
      documentNumber,
      fingerprint: base,
    });

  const booked = (id: string): BankSyncTransaction => ({
    id,
    posted: new Date(`${DAY}T00:00:00Z`),
    amount: -fare.amount,
    description: fare.payee,
    payee: fare.payee,
    memo: '',
    pending: false,
  });

  /** A pull's statement import of `rows`: placed and saved in one transaction, as the pipeline does. */
  const importRows = (rows: Transaction[]) =>
    dataSource.transaction(async manager => {
      const flagged = await flagFingerprintDuplicates(manager, rows, statement, () => {});
      await manager.save(Transaction, rows);
      return flagged;
    });

  /** What the workspace spends: counted rows only. */
  const spent = async () =>
    Number(
      (
        await txRepo.query(
          `SELECT COALESCE(SUM(debit), 0) AS total FROM transactions
            WHERE workspace_id = $1 AND is_duplicate = false AND is_pending = false`,
          [workspaceId],
        )
      )[0].total,
    );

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
    pending = new BankSyncPendingService(
      txRepo,
      // Rows here keep their bank id when they book: no look-alike is ever compared.
      { applyTolerantRules: () => ({ isMatch: false }) } as unknown as IntelligentDeduplicationService,
      { reassess: async () => undefined } as unknown as TaxAssignmentService,
      new ManualRowDuplicateService(txRepo),
    );

    workspaceId = (
      await dataSource.getRepository(Workspace).save({ name: 'Sync WS', currency: 'EUR' })
    ).id;
    const users = dataSource.getRepository(User);
    const userId = (
      await users.save(
        users.create({
          email: `member-${randomUUID()}@example.com`,
          passwordHash: 'x',
          name: 'Member One',
          workspaceId,
        }),
      )
    ).id;
    const statements = dataSource.getRepository(Statement);
    statement = await statements.save(
      statements.create({
        userId,
        workspaceId,
        fileName: 'demo-bank-checking.ofx',
        filePath: `/tmp/${randomUUID()}.ofx`,
        fileType: FileType.OFX,
        fileSize: 1,
        fileHash: randomUUID(),
        bankName: BankName.OTHER,
        status: StatementStatus.COMPLETED,
        accountNumber: ACCOUNT,
        currency: fare.currency,
      }),
    );
    base = generateTransactionFingerprint({
      workspaceId,
      accountNumber: ACCOUNT,
      date: DAY,
      amount: fare.amount,
      currency: fare.currency,
      direction: 'debit',
      merchant: fare.payee,
    });
  }, 180_000);

  afterAll(async () => {
    await dataSource?.destroy();
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  }, 60_000);

  beforeEach(async () => {
    await txRepo.query('DELETE FROM transactions');
  }, 30_000);

  it('counts two pending fares that book in the same pull', async () => {
    await stored({ isPending: true, documentNumber: `${ACCOUNT}:AUTH-A` });
    await stored({ isPending: true, documentNumber: `${ACCOUNT}:AUTH-B` });

    const settled = await pending.settle(
      workspaceId,
      { id: ACCOUNT } as never,
      [booked('AUTH-A'), booked('AUTH-B')],
      fare.currency,
      new Date(`${DAY}T12:00:00Z`),
    );

    expect(settled.posted).toHaveLength(2);
    const rows = await txRepo.find({ where: { workspaceId }, order: { documentNumber: 'ASC' } });
    expect(rows.map(row => [row.documentNumber, row.isDuplicate, row.fingerprint])).toEqual([
      [`${ACCOUNT}:AUTH-A`, false, base],
      [`${ACCOUNT}:AUTH-B`, false, occurrenceFingerprint(base, 2)],
    ]);
    expect(await spent()).toBeCloseTo(5.8);
  });

  it("makes a bank text message's row the copy of the fare it announced once that fare books", async () => {
    const statements = dataSource.getRepository(Statement);
    const message = await statements.save(
      statements.create({
        userId: statement.userId,
        workspaceId,
        fileName: 'sms-fare.csv',
        filePath: `/tmp/${randomUUID()}.csv`,
        fileType: FileType.CSV,
        fileSize: 1,
        fileHash: randomUUID(),
        bankName: BankName.OTHER,
        status: StatementStatus.COMPLETED,
        currency: fare.currency,
        parsingDetails: { detectedBy: 'sms' },
      }),
    );
    const announced = await stored({ statementId: message.id });
    await stored({ isPending: true, documentNumber: `${ACCOUNT}:AUTH-A` });

    await pending.settle(
      workspaceId,
      { id: ACCOUNT } as never,
      [booked('AUTH-A')],
      fare.currency,
      new Date(`${DAY}T12:00:00Z`),
    );

    const synced = await txRepo.findOneByOrFail({ documentNumber: `${ACCOUNT}:AUTH-A` });
    expect(synced.isDuplicate).toBe(false);
    expect(await txRepo.findOneByOrFail({ id: announced.id })).toMatchObject({
      isDuplicate: true,
      duplicateOfId: synced.id,
      duplicateMatchType: 'sms',
    });
    expect(await spent()).toBeCloseTo(fare.amount);
  });

  it('still flags a booked fare already uploaded from a statement', async () => {
    const uploaded = await stored({ fingerprint: base, documentNumber: null });
    await stored({ isPending: true, documentNumber: `${ACCOUNT}:AUTH-A` });

    await pending.settle(
      workspaceId,
      { id: ACCOUNT } as never,
      [booked('AUTH-A')],
      fare.currency,
      new Date(`${DAY}T12:00:00Z`),
    );

    const synced = await txRepo.findOneByOrFail({ documentNumber: `${ACCOUNT}:AUTH-A` });
    expect(synced).toMatchObject({ isDuplicate: true, duplicateOfId: uploaded.id });
    expect(await spent()).toBeCloseTo(2.9);
  });

  it("counts a fare from the next day's pull beside an alike one booked the day before", async () => {
    await stored({ fingerprint: base, documentNumber: `${ACCOUNT}:FARE-A` });
    const fareB = draft(`${ACCOUNT}:FARE-B`);

    const flagged = await importRows([fareB]);

    expect(flagged).toBe(0);
    expect(fareB).toMatchObject({ isDuplicate: false, fingerprint: occurrenceFingerprint(base, 2) });
    expect(await spent()).toBeCloseTo(5.8);
  });

  it('counts two new fares of one pull beside an alike stored one', async () => {
    await stored({ fingerprint: base, documentNumber: `${ACCOUNT}:FARE-A` });
    const fares = [draft(`${ACCOUNT}:FARE-B`), draft(`${ACCOUNT}:FARE-C`)];

    const flagged = await importRows(fares);

    expect(flagged).toBe(0);
    expect(await spent()).toBeCloseTo(8.7);
  });

  it('keeps a re-pulled fare under the same bank id a duplicate', async () => {
    const fareA = await stored({ fingerprint: base, documentNumber: `${ACCOUNT}:FARE-A` });
    const again = draft(`${ACCOUNT}:FARE-A`);

    const flagged = await importRows([again]);

    expect(flagged).toBe(1);
    expect(again).toMatchObject({ isDuplicate: true, duplicateOfId: fareA.id, fingerprint: base });
  });

  it('flags an uploaded statement row repeating a synced fare', async () => {
    const fareA = await stored({ fingerprint: base, documentNumber: `${ACCOUNT}:FARE-A` });
    const printed = draft('000123');

    const flagged = await importRows([printed]);

    expect(flagged).toBe(1);
    expect(printed).toMatchObject({ isDuplicate: true, duplicateOfId: fareA.id });
  });

  it('places the same new fare once when two pulls of the account are imported at once', async () => {
    await stored({ fingerprint: base, documentNumber: `${ACCOUNT}:FARE-A` });

    const imports = await Promise.allSettled([
      importRows([draft(`${ACCOUNT}:FARE-B`)]),
      importRows([draft(`${ACCOUNT}:FARE-B`)]),
    ]);

    expect(imports.map(result => result.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(await spent()).toBeCloseTo(5.8);
  });

  describe('a pull of an account without a wallet', () => {
    /** An account id with LIKE wildcards in it: they must match only themselves. */
    const odd = 'ACT_1%';
    let dedupe: BankSyncDedupeService;

    beforeAll(() => {
      const importConfig = new ImportConfigService(new ConfigService());
      dedupe = new BankSyncDedupeService(
        txRepo,
        new IntelligentDeduplicationService(importConfig),
        importConfig,
      );
    });

    const pulled = (ids: string[], listed: string[]) =>
      dedupe.withoutKnownRows(
        workspaceId,
        { id: odd, walletId: null } as never,
        ids.map(booked),
        fare.currency,
        listed.map(booked),
      );

    it('drops a fare the bank renumbered, compared with the rows the account sent before', async () => {
      // Stored as a pull stores it: the payee is the purpose too.
      await stored({ fingerprint: base, documentNumber: `${odd}:F-1`, paymentPurpose: fare.payee });

      expect(await pulled(['F-1R'], ['F-1R'])).toEqual([]);
    });

    it("keeps a fare when only another account's id matches the escaped pattern", async () => {
      await stored({ fingerprint: base, documentNumber: 'ACTX1Q:G-1', paymentPurpose: fare.payee });

      expect((await pulled(['F-2'], ['F-2'])).map(row => row.id)).toEqual(['F-2']);
    });

    it('keeps a fare beside an alike one the same pull listed and just booked', async () => {
      // Booked from its pending row a moment ago: the provider lists it, so it is another payment.
      await stored({ fingerprint: base, documentNumber: `${odd}:A`, paymentPurpose: fare.payee });

      expect((await pulled(['B'], ['A', 'B'])).map(row => row.id)).toEqual(['B']);
    });
  });

  describe('a wallet switched to another feed', () => {
    const OLD = 'ACT-OLD';
    const NEW = 'ACT-NEW';
    const DAY_BEFORE = '2026-03-09';
    let walletId: string;
    let oldStatement: Statement;
    let newStatement: Statement;
    let walletPending: BankSyncPendingService;
    let dedupe: BankSyncDedupeService;

    const fingerprintOf = (accountNumber: string, day: string) =>
      generateTransactionFingerprint({
        workspaceId,
        accountNumber,
        date: day,
        amount: fare.amount,
        currency: fare.currency,
        direction: 'debit',
        merchant: fare.payee,
      });

    beforeAll(async () => {
      const importConfig = new ImportConfigService(new ConfigService());
      const deduplication = new IntelligentDeduplicationService(importConfig);
      walletPending = new BankSyncPendingService(
        txRepo,
        deduplication,
        { reassess: async () => undefined } as unknown as TaxAssignmentService,
        new ManualRowDuplicateService(txRepo),
      );
      dedupe = new BankSyncDedupeService(txRepo, deduplication, importConfig);
      const wallets = dataSource.getRepository(Wallet);
      walletId = (
        await wallets.save(
          wallets.create({
            userId: statement.userId,
            workspaceId,
            name: 'Demo checking',
            currency: fare.currency,
          }),
        )
      ).id;
      const statements = dataSource.getRepository(Statement);
      const feedStatement = (accountNumber: string) =>
        statements.save(
          statements.create({
            userId: statement.userId,
            workspaceId,
            fileName: `demo-${accountNumber}.ofx`,
            filePath: `/tmp/${randomUUID()}.ofx`,
            fileType: FileType.OFX,
            fileSize: 1,
            fileHash: randomUUID(),
            bankName: BankName.OTHER,
            status: StatementStatus.COMPLETED,
            accountNumber,
            currency: fare.currency,
          }),
        );
      oldStatement = await feedStatement(OLD);
      newStatement = await feedStatement(NEW);
    });

    /** A row the previous feed stored: booked (with its fingerprint) or still pending. */
    const oldRow = (id: string, day: string, isPending: boolean) =>
      stored({
        statementId: oldStatement.id,
        walletId,
        transactionDate: day as unknown as Date,
        paymentPurpose: fare.payee,
        documentNumber: `${OLD}:${id}`,
        isPending,
        fingerprint: isPending ? null : fingerprintOf(OLD, day),
      });

    const listed = (id: string, day: string, pending = false): BankSyncTransaction => ({
      ...booked(id),
      posted: new Date(`${day}T00:00:00Z`),
      pending,
    });

    /** A pull of the new feed: pending rows settled, known rows dropped, the rest imported. */
    const pull = async (rows: BankSyncTransaction[]) => {
      const account = { id: NEW, walletId } as never;
      const { incoming } = await walletPending.settle(
        workspaceId,
        account,
        rows,
        fare.currency,
        new Date(`${DAY}T12:00:00Z`),
      );
      const fresh = await dedupe.withoutKnownRows(workspaceId, account, incoming, fare.currency, rows);
      const drafts = fresh.map(row =>
        txRepo.create({
          workspaceId,
          statementId: newStatement.id,
          walletId,
          transactionDate: formatDay(row.posted) as unknown as Date,
          counterpartyName: fare.payee,
          paymentPurpose: fare.payee,
          currency: fare.currency,
          transactionType: TransactionType.EXPENSE,
          amount: fare.amount,
          debit: fare.amount,
          credit: null,
          isVerified: false,
          isDuplicate: false,
          isPending: row.pending,
          documentNumber: `${NEW}:${row.id}`,
          fingerprint: row.pending ? null : fingerprintOf(NEW, formatDay(row.posted)),
        }),
      );
      await dataSource.transaction(async manager => {
        await flagFingerprintDuplicates(manager, drafts, newStatement, () => {});
        await manager.save(Transaction, drafts);
      });
    };

    it('counts a fare booked and an alike one held the same day once both book', async () => {
      await oldRow('FARE-1', DAY, false);
      await oldRow('FARE-2', DAY, true);

      await pull([listed('NEW-1', DAY), listed('NEW-2', DAY)]);

      expect(await spent()).toBeCloseTo(5.8);
    });

    it('counts them both when the new feed first lists the second fare as pending', async () => {
      await oldRow('FARE-1', DAY, false);
      await oldRow('FARE-2', DAY, true);

      await pull([listed('NEW-1', DAY), listed('NEW-2', DAY, true)]);
      expect(await spent()).toBeCloseTo(2.9);
      await pull([listed('NEW-1', DAY), listed('NEW-2', DAY)]);

      expect(await spent()).toBeCloseTo(5.8);
    });

    it('counts a fare booked the day before beside the held one once it books', async () => {
      await oldRow('FARE-1', DAY_BEFORE, false);
      await oldRow('FARE-2', DAY, true);

      await pull([listed('NEW-1', DAY_BEFORE), listed('NEW-2', DAY, true)]);
      await pull([listed('NEW-1', DAY_BEFORE), listed('NEW-2', DAY)]);

      expect(await spent()).toBeCloseTo(5.8);
    });

    it('books a single held fare once (#1920)', async () => {
      await oldRow('FARE-2', DAY, true);

      await pull([listed('NEW-2', DAY)]);
      await pull([listed('NEW-2', DAY)]);

      expect(await spent()).toBeCloseTo(2.9);
    });

    it('counts a booked fare the new feed replays once', async () => {
      await oldRow('FARE-1', DAY, false);

      await pull([listed('NEW-1', DAY)]);
      await pull([listed('NEW-1', DAY)]);

      expect(await spent()).toBeCloseTo(2.9);
    });
  });

  it('finishes five imports of one account at once on a pool of three connections', async () => {
    const small = new DataSource({
      type: 'postgres',
      url: scratchUrl(SCRATCH_DB),
      entities: ENTITIES,
      synchronize: false,
      logging: false,
      extra: { max: 3 },
    });
    await small.initialize();
    try {
      const manualRows = new ManualRowDuplicateService(small.getRepository(Transaction));
      // As the import does: every read while the account's lock is held is on its own connection.
      const imports = Array.from({ length: 5 }, (_, index) =>
        small.transaction(async manager => {
          const rows = [draft(`${ACCOUNT}:FARE-${index}`)];
          await flagFingerprintDuplicates(manager, rows, statement, () => {});
          await manualRows.flagRepeats(rows, workspaceId, manager);
          await manager.save(Transaction, rows);
        }),
      );
      await Promise.all(imports);
      expect(await spent()).toBeCloseTo(14.5);
    } finally {
      await small.destroy();
    }
  }, 60_000);
});
