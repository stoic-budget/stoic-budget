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
import { DataSource, Repository } from 'typeorm';

import * as entityIndex from '../../src/entities';
import {
  Payable,
  PayablePayment,
  PayableStatus,
  User,
  Wallet,
  Workspace,
} from '../../src/entities';
import { ExchangeRatesService } from '../../src/modules/exchange-rates/exchange-rates.service';
import { NotificationsService } from '../../src/modules/notifications/notifications.service';
import { PayablesService } from '../../src/modules/payables/payables.service';
import { PayablesExportService } from '../../src/modules/payables/payables-export.service';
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
        WorkspaceCurrencyService,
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

  it('keeps the payment recorded meanwhile in the paid amount', async () => {
    const payableRepo = dataSource.getRepository(Payable);
    const payable = await payableRepo.save(
      payableRepo.create({
        workspaceId,
        createdById: userId,
        vendor: 'ACME Store',
        amount: 100,
        currency: 'EUR',
        dueDate: new Date(),
        status: PayableStatus.TO_PAY,
      }),
    );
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
});
