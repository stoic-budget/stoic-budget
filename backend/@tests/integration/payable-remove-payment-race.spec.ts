/**
 * Integration test — removing a bill payment while another one is recorded,
 * against a real Postgres (#1132).
 *
 * Every payment writer locks the bill's row before it reads the payment log.
 * A removal that did not would work its total out from a log without the new
 * payment and write that total over the other writer's. The overlap is forced:
 * the removal is held right after it has read the log.
 */
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Client as PgClient } from 'pg';
import { DataSource, EntityManager, IsNull, Not, Repository } from 'typeorm';

import * as entityIndex from '../../src/entities';
import {
  Payable,
  PayablePayment,
  PayableStatus,
  Transaction,
  TransactionType,
  User,
  Wallet,
  Workspace,
} from '../../src/entities';
import { ExchangeRatesService } from '../../src/modules/exchange-rates/exchange-rates.service';
import { NotificationsService } from '../../src/modules/notifications/notifications.service';
import { PayableOccurrencesService } from '../../src/modules/payables/payable-occurrences.service';
import { PayableRecurrenceService } from '../../src/modules/payables/payable-recurrence.service';
import { PayablesService } from '../../src/modules/payables/payables.service';
import { PayablesExportService } from '../../src/modules/payables/payables-export.service';
import { UnbookedPaymentsService } from '../../src/modules/payables/unbooked-payments.service';
import { WorkspaceCurrencyService } from '../../src/modules/workspaces/workspace-currency.service';

const BASE_URL = process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_remove_payment_race_${process.pid}`;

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

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe('removing a bill payment while another is recorded (real Postgres)', () => {
  vi.setConfig({ testTimeout: 60_000 });

  let dataSource: DataSource;
  let payables: PayablesService;
  let occurrences: PayableOccurrencesService;
  let unbooked: UnbookedPaymentsService;
  let workspaceId: string;
  let userId: string;
  let walletId: string;

  beforeAll(async () => {
    const admin = new PgClient({ connectionString: scratchUrl('postgres') });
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

    const moduleRef = await Test.createTestingModule({
      providers: [
        PayablesService,
        PayableOccurrencesService,
        UnbookedPaymentsService,
        WorkspaceCurrencyService,
        { provide: PayableRecurrenceService, useValue: {} },
        { provide: ExchangeRatesService, useValue: { getRateQuote: vi.fn(), getRate: vi.fn() } },
        { provide: NotificationsService, useValue: { createForWorkspaceMembers: vi.fn() } },
        { provide: PayablesExportService, useValue: {} },
        ...ENTITIES.map(entity => ({
          provide: getRepositoryToken(entity),
          useValue: dataSource.getRepository(entity),
        })),
      ],
    }).compile();
    payables = moduleRef.get(PayablesService);
    occurrences = moduleRef.get(PayableOccurrencesService);
    unbooked = moduleRef.get(UnbookedPaymentsService);

    workspaceId = (
      await dataSource.getRepository(Workspace).save({ name: 'Race WS', currency: 'EUR' })
    ).id;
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
    const wallets = dataSource.getRepository(Wallet);
    walletId = (
      await wallets.save(wallets.create({ userId, workspaceId, name: 'Till', currency: 'EUR' }))
    ).id;
  }, 180_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await dataSource?.destroy();
    const admin = new PgClient({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  }, 60_000);

  /** Resolves once some session of the scratch database waits on a row lock. */
  async function someoneWaitsOnALock(): Promise<void> {
    for (let attempt = 0; attempt < 100; attempt++) {
      const [row]: Array<{ waiting: number }> = await dataSource.query(
        `SELECT count(*)::int AS waiting FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      );
      if (row.waiting > 0) return;
      await sleep(50);
    }
  }

  afterEach(async () => {
    vi.restoreAllMocks();
    await dataSource.query('DELETE FROM "payable_match_rejections"');
    await dataSource.query('DELETE FROM "payable_payments"');
    await dataSource.query('DELETE FROM "payables"');
    await dataSource.query('DELETE FROM "transactions" WHERE "workspace_id" = $1', [workspaceId]);
  });

  const bill = (vendor = 'ACME Store') => {
    const payableRepo = dataSource.getRepository(Payable);
    return payableRepo.save(
      payableRepo.create({
        workspaceId,
        createdById: userId,
        vendor,
        amount: 100,
        currency: 'EUR',
        dueDate: new Date(),
        status: PayableStatus.TO_PAY,
      }),
    );
  };

  /** A bank row spent today, as an unbooked payment of the same amount is matched to. */
  const bankRow = (amount = 40) => {
    const rows = dataSource.getRepository(Transaction);
    return rows.save(
      rows.create({
        workspaceId,
        transactionDate: new Date(),
        counterpartyName: 'ACME Store',
        paymentPurpose: 'Wireless Buds',
        currency: 'EUR',
        transactionType: TransactionType.EXPENSE,
        amount,
        debit: amount,
        isVerified: true,
      }),
    );
  };

  /**
   * Holds the first raw query whose SQL contains `marker` (before it runs)
   * until `release` settles (by default: another session waits on a lock).
   */
  function holdQuery(
    marker: string,
    release: () => Promise<unknown> = someoneWaitsOnALock,
  ): Promise<void> {
    let reached!: () => void;
    const held = new Promise<void>(resolve => {
      reached = resolve;
    });
    const originalQuery = EntityManager.prototype.query;
    let done = false;
    vi.spyOn(EntityManager.prototype, 'query').mockImplementation(async function (
      this: EntityManager,
      ...args: Parameters<EntityManager['query']>
    ) {
      if (!done && String(args[0]).includes(marker)) {
        done = true;
        reached();
        await release().catch(() => undefined);
      }
      return originalQuery.apply(this, args);
    });
    return held;
  }

  it('keeps the payment recorded meanwhile in the paid amount', async () => {
    const payableRepo = dataSource.getRepository(Payable);
    const payable = await bill();
    await payables.addPayment(payable.id, workspaceId, userId, { amount: 40 });
    const [first] = await payables.listPayments(payable.id, workspaceId);

    // Holds the removal right after it has read the payment log (the first
    // `find` on payments it makes), until the other writer is through or waits.
    let releaseRemoval!: () => void;
    const removalMayGoOn = new Promise<void>(resolve => {
      releaseRemoval = resolve;
    });
    let removalHasRead!: () => void;
    const removalRead = new Promise<void>(resolve => {
      removalHasRead = resolve;
    });
    const originalFind = Repository.prototype.find;
    let held = false;
    vi.spyOn(Repository.prototype, 'find').mockImplementation(async function (
      this: Repository<object>,
      ...args: Parameters<Repository<object>['find']>
    ) {
      const rows = await originalFind.apply(this, args);
      if (!held && this.metadata.target === PayablePayment) {
        held = true;
        removalHasRead();
        await removalMayGoOn;
      }
      return rows;
    });

    const removal = payables.removePayment(payable.id, first.id, workspaceId);
    await removalRead;
    const addition = payables.addPayment(payable.id, workspaceId, userId, {
      amount: 60,
      payFromWalletId: walletId,
    });
    await Promise.race([addition.catch(() => undefined), someoneWaitsOnALock()]);
    releaseRemoval();
    await Promise.all([removal, addition]);
    vi.restoreAllMocks();

    const stored = await payableRepo.findOneByOrFail({ id: payable.id, workspaceId });
    const left = await dataSource
      .getRepository(PayablePayment)
      .find({ where: { payableId: payable.id, workspaceId } });
    expect(left.map(row => Number(row.amount))).toEqual([60]);
    expect(Number(stored.paidAmount)).toBe(60);
    expect(stored.status).toBe(PayableStatus.PARTIALLY_PAID);
  });

  it('removes a payment while another bill links it to its bank row, without a deadlock', async () => {
    const payable = await bill();
    const other = await bill('Example Utilities');
    await payables.addPayment(payable.id, workspaceId, userId, { amount: 40 });
    const [unbooked] = await payables.listPayments(payable.id, workspaceId);
    await bankRow();

    // Recording a payment on the other bill links the unbooked one; it is held
    // just before it points the first bill at the row, until the removal waits.
    const linkerHeld = holdQuery('UPDATE payables SET linked_transaction_id');
    const linking = payables.addPayment(other.id, workspaceId, userId, { amount: 10 });
    await linkerHeld;
    const removal = payables.removePayment(payable.id, unbooked.id, workspaceId);

    const [linked, removed] = await Promise.all([linking, removal]);
    expect(Number(linked.paidAmount)).toBe(10);
    expect(Number(removed.paidAmount)).toBe(0);
    expect(removed.linkedTransactionId).toBeNull();
    expect(
      await dataSource.getRepository(PayablePayment).count({ where: { payableId: payable.id } }),
    ).toBe(0);
  });

  it('removes a payment while its bank row is refused for the bill, without a deadlock', async () => {
    const payable = await bill();
    const row = await bankRow();
    await payables.addPayment(payable.id, workspaceId, userId, {
      amount: 40,
      linkedTransactionId: row.id,
    });
    const [payment] = await payables.listPayments(payable.id, workspaceId);
    // Refused once already (and linked again by hand since): the refusal is not
    // inserted again, so nothing but an explicit lock takes the bill first.
    await dataSource.query(
      `INSERT INTO "payable_match_rejections" ("workspace_id", "payable_id", "transaction_id")
       VALUES ($1, $2, $3)`,
      [workspaceId, payable.id, row.id],
    );

    // "Not this payment" is held after it unlinked the payment, before the bill.
    const rejectHeld = holdQuery('UPDATE "payables" SET "linked_transaction_id" = NULL');
    const rejecting = occurrences.reject(payable.id, workspaceId, userId, row.id);
    await rejectHeld;
    const removal = payables.removePayment(payable.id, payment.id, workspaceId);

    const [, removed] = await Promise.all([rejecting, removal]);
    expect(Number(removed.paidAmount)).toBe(0);
    expect(removed.linkedTransactionId).toBeNull();
    expect(
      await dataSource.getRepository(PayablePayment).count({ where: { payableId: payable.id } }),
    ).toBe(0);
  });

  it('links what it can while another payment holds a bill, and the rest on a later run', async () => {
    const first = await bill();
    const second = await bill('Example Utilities');
    await payables.addPayment(first.id, workspaceId, userId, { amount: 40 });
    await payables.addPayment(second.id, workspaceId, userId, { amount: 30 });
    await bankRow(40);
    await bankRow(30);
    const payments = dataSource.getRepository(PayablePayment);

    // A payment on the second bill holds that bill and is about to link both
    // unbooked payments; meanwhile an import links in a transaction of its own.
    let importRun!: Promise<number>;
    let importStarted!: () => void;
    const started = new Promise<void>(resolve => {
      importStarted = resolve;
    });
    const paymentHeld = holdQuery('SELECT id FROM payables WHERE workspace_id = $1', async () => {
      await started;
      await Promise.race([importRun, someoneWaitsOnALock()]);
    });
    const payment = payables.addPayment(second.id, workspaceId, userId, { amount: 10 });
    await paymentHeld;
    importRun = unbooked.linkUnbooked(workspaceId);
    importStarted();

    const [linkedByImport, paid] = await Promise.all([importRun, payment]);
    // The second bill was held: the import linked only the first one's payment.
    expect(linkedByImport).toBe(1);
    expect(Number(paid.paidAmount)).toBe(40);
    // The payment's own run picked up the one the import skipped.
    const unlinked = await payments.count({
      where: { workspaceId, transactionId: IsNull(), amount: Not(10) },
    });
    expect(unlinked).toBe(0);
    expect(await unbooked.linkUnbooked(workspaceId)).toBe(0);
  });

  it('leaves the bill unlinked when its payment is removed after the candidates were read', async () => {
    const payable = await bill();
    await payables.addPayment(payable.id, workspaceId, userId, { amount: 40 });
    const [payment] = await payables.listPayments(payable.id, workspaceId);
    await bankRow();

    let removal!: Promise<Payable>;
    let removalStarted!: () => void;
    const started = new Promise<void>(resolve => {
      removalStarted = resolve;
    });
    const linkerHeld = holdQuery('SELECT id FROM payables WHERE workspace_id = $1', async () => {
      await started;
      await removal;
    });
    const linking = unbooked.linkUnbooked(workspaceId);
    await linkerHeld;
    removal = payables.removePayment(payable.id, payment.id, workspaceId);
    removalStarted();

    const [linked] = await Promise.all([linking, removal]);
    expect(linked).toBe(0);
    const stored = await dataSource
      .getRepository(Payable)
      .findOneByOrFail({ id: payable.id, workspaceId });
    expect(stored.linkedTransactionId).toBeNull();
  });
});
