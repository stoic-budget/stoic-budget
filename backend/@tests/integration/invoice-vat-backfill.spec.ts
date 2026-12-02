/**
 * Integration test — the operator command that recomputes the VAT of invoice
 * payments paid before #1202 (#1127), against a real Postgres. Rows are built
 * as the old code left them (one stale single-rate figure over a mixed-rate
 * invoice) by writing the payments directly, with no tax subscriber on.
 */
import { randomUUID } from 'node:crypto';
import { Client as PgClient } from 'pg';
import { DataSource } from 'typeorm';

import * as entityIndex from '../../src/entities';
import {
  AuditEvent,
  BankName,
  Category,
  CategoryType,
  Client,
  FileType,
  Invoice,
  InvoiceLineItem,
  InvoiceStatus,
  Payable,
  PayableDirection,
  PayablePayment,
  PayableSource,
  PayableStatus,
  Statement,
  StatementStatus,
  TaxRate,
  TaxSource,
  Transaction,
  TransactionType,
  User,
  Workspace,
} from '../../src/entities';
import {
  backfillInvoiceVat,
  recordBackfillRun,
} from '../../src/modules/payables/invoice-vat-backfill';

const BASE_URL = process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_invoice_vat_backfill_${process.pid}`;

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

interface World {
  workspaceId: string;
  userId: string;
  clientId: string;
  statementId: string;
  salesId: string;
  standard: string;
  reduced: string;
}

describe('the invoice VAT backfill (real Postgres)', () => {
  vi.setConfig({ testTimeout: 60_000 });
  const HOOK_TIMEOUT = 180_000;

  let dataSource: DataSource;
  let one: World;
  let two: World;

  async function world(name: string): Promise<World> {
    const workspaceId = (
      await dataSource.getRepository(Workspace).save({ name, currency: 'EUR' })
    ).id;
    const userId = (
      await dataSource.getRepository(User).save(
        dataSource.getRepository(User).create({
          email: `member-${randomUUID()}@example.com`,
          passwordHash: 'x',
          name: 'Member One',
          workspaceId,
        }),
      )
    ).id;
    const clientId = (
      await dataSource
        .getRepository(Client)
        .save({ workspaceId, name: 'Client One GmbH', currency: 'EUR', email: 'billing@example.com' })
    ).id;
    const taxRates = dataSource.getRepository(TaxRate);
    const standard = (
      await taxRates.save({ workspaceId, name: 'Standard 19%', rate: 19, isDefault: true })
    ).id;
    const reduced = (await taxRates.save({ workspaceId, name: 'Reduced 7%', rate: 7 })).id;
    const salesId = (
      await dataSource
        .getRepository(Category)
        .save({ workspaceId, userId, name: 'Sales', type: CategoryType.INCOME })
    ).id;
    const statementId = (
      await dataSource.getRepository(Statement).save(
        dataSource.getRepository(Statement).create({
          userId,
          workspaceId,
          fileName: 'bank.pdf',
          filePath: '/tmp/bank.pdf',
          fileType: FileType.PDF,
          fileSize: 1,
          fileHash: randomUUID(),
          bankName: BankName.OTHER,
          status: StatementStatus.COMPLETED,
          currency: 'EUR',
        }),
      )
    ).id;
    return { workspaceId, userId, clientId, statementId, salesId, standard, reduced };
  }

  /** A sent invoice, 100 net at 19 % and 100 net at 7 % (226 gross, 26 VAT), and the row that paid it. */
  async function paidRow(
    w: World,
    options: { currency?: string; stale?: Partial<Transaction>; loanOf?: string } = {},
  ): Promise<string> {
    const payable = await dataSource.getRepository(Payable).save(
      dataSource.getRepository(Payable).create({
        workspaceId: w.workspaceId,
        createdById: w.userId,
        direction: PayableDirection.RECEIVABLE,
        vendor: 'Client One GmbH',
        amount: 226,
        currency: 'EUR',
        dueDate: new Date('2026-03-15'),
        status: PayableStatus.PAID,
        source: PayableSource.INVOICE,
      }),
    );
    const invoice = await dataSource.getRepository(Invoice).save(
      dataSource.getRepository(Invoice).create({
        workspaceId: w.workspaceId,
        clientId: w.clientId,
        invoiceNumber: `INV-${randomUUID().slice(0, 8)}`,
        status: InvoiceStatus.PAID,
        issueDate: '2026-03-01',
        dueDate: '2026-03-15',
        currency: 'EUR',
        pricesIncludeTax: false,
        subtotal: 200,
        taxTotal: 26,
        total: 226,
        payableId: payable.id,
      }),
    );
    await dataSource.getRepository(InvoiceLineItem).save(
      [w.standard, w.reduced].map((taxRateId, sortOrder) =>
        dataSource.getRepository(InvoiceLineItem).create({
          invoiceId: invoice.id,
          description: `Service ${sortOrder + 1}`,
          quantity: 1,
          unitPrice: 100,
          taxRateId,
          sortOrder,
        }),
      ),
    );
    const row = await dataSource.getRepository(Transaction).save(
      dataSource.getRepository(Transaction).create({
        workspaceId: w.workspaceId,
        statementId: w.statementId,
        transactionDate: new Date('2026-03-10'),
        counterpartyName: 'CLIENT ONE GMBH',
        paymentPurpose: 'INV-1',
        currency: options.currency ?? 'EUR',
        transactionType: TransactionType.INCOME,
        categoryId: w.salesId,
        amount: 226,
        credit: 226,
        debit: null,
        loanInterestOfId: options.loanOf ?? null,
        // What the code before #1202 left: the default rate over the whole row.
        taxRateId: w.standard,
        taxSource: TaxSource.DEFAULT,
        taxAmount: 36.08,
        taxNetAmount: 189.92,
        taxNotionalAmount: 36.08,
        taxReverseCharge: false,
        ...options.stale,
      }),
    );
    await dataSource.getRepository(PayablePayment).save(
      dataSource.getRepository(PayablePayment).create({
        payableId: payable.id,
        workspaceId: w.workspaceId,
        amount: 226,
        paidOn: '2026-03-10',
        transactionId: row.id,
      }),
    );
    return row.id;
  }

  const stored = async (id: string) => {
    const row = await dataSource.getRepository(Transaction).findOneByOrFail({ id });
    return {
      taxRateId: row.taxRateId,
      taxSource: row.taxSource,
      taxAmount: Number(row.taxAmount),
      taxNetAmount: Number(row.taxNetAmount),
      taxNotionalAmount: Number(row.taxNotionalAmount),
      taxReverseCharge: row.taxReverseCharge,
    };
  };

  /** Changes on every UPDATE of the row, even one that writes the same values. */
  const version = async (id: string) =>
    (await dataSource.query('SELECT xmin::text AS v FROM transactions WHERE id = $1', [id]))[0].v;

  const runEvents = () =>
    dataSource
      .getRepository(AuditEvent)
      .createQueryBuilder('event')
      .where("event.meta ->> 'operation' = 'backfill_invoice_vat'")
      .getCount();

  const STALE = {
    taxRateId: expect.any(String),
    taxSource: TaxSource.DEFAULT,
    taxAmount: 36.08,
    taxNetAmount: 189.92,
    taxNotionalAmount: 36.08,
    taxReverseCharge: false,
  };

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
  }, HOOK_TIMEOUT);

  beforeEach(async () => {
    one = await world('VAT WS one');
    two = await world('VAT WS two');
  }, HOOK_TIMEOUT);

  afterAll(async () => {
    await dataSource?.destroy();
    const admin = new PgClient({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  }, HOOK_TIMEOUT);

  it('corrects a stale single-rate figure over a mixed-rate invoice', async () => {
    const id = await paidRow(one);

    const result = await backfillInvoiceVat(dataSource, { dryRun: false });

    expect(await stored(id)).toEqual({
      taxRateId: null,
      taxSource: TaxSource.PARSED,
      taxAmount: 26,
      taxNetAmount: 200,
      taxNotionalAmount: 26,
      taxReverseCharge: false,
    });
    expect(result[one.workspaceId]).toMatchObject({ examined: 1, changed: 1, unchanged: 0 });
  });

  it('leaves locked, manual, foreign-currency and loan-interest rows as they are', async () => {
    const locked = await paidRow(one, { stale: { taxLocked: true } });
    const manual = await paidRow(one, { stale: { taxSource: TaxSource.MANUAL } });
    // Other currency than its invoices, holding invoice figures: not cleared either.
    const foreign = await paidRow(one, {
      currency: 'USD',
      stale: { taxSource: TaxSource.PARSED, taxAmount: 30, taxNetAmount: 196, taxNotionalAmount: 30 },
    });
    const parent = await paidRow(one, { stale: { taxLocked: true } });
    const interest = await paidRow(one, { loanOf: parent });
    const ids = [locked, manual, foreign, interest];
    const before = await Promise.all(ids.map(async id => [await stored(id), await version(id)]));

    const result = await backfillInvoiceVat(dataSource, { dryRun: false });

    expect(await Promise.all(ids.map(async id => [await stored(id), await version(id)]))).toEqual(
      before,
    );
    expect(result[one.workspaceId]).toEqual({
      examined: 4,
      changed: 0,
      unchanged: 0,
      skippedLocked: 2,
      skippedManual: 1,
      skippedForeignCurrency: 1,
      skippedNotInvoices: 0,
      failed: 0,
    });
  });

  it('leaves a default-sourced row whose figures already match, and stamps one that differs', async () => {
    // Already what the invoices say, under the engine's source.
    const matching = await paidRow(one, {
      stale: {
        taxRateId: null,
        taxSource: TaxSource.RULE,
        taxAmount: 26,
        taxNetAmount: 200,
        taxNotionalAmount: 26,
      },
    });
    const differing = await paidRow(one);
    const before = [await stored(matching), await version(matching)];

    const result = await backfillInvoiceVat(dataSource, { dryRun: false, workspaceId: one.workspaceId });

    expect([await stored(matching), await version(matching)]).toEqual(before);
    expect(await stored(differing)).toMatchObject({ taxSource: TaxSource.PARSED, taxAmount: 26 });
    expect(result[one.workspaceId]).toMatchObject({ examined: 2, changed: 1, unchanged: 1 });
  });

  it('writes nothing on a dry run and reports what a real run reports', async () => {
    const id = await paidRow(one);
    await paidRow(one, { stale: { taxLocked: true } });
    const stale = [await stored(id), await version(id)];

    const eventsBefore = await runEvents();
    const dry = await backfillInvoiceVat(dataSource, { dryRun: true });

    expect([await stored(id), await version(id)]).toEqual(stale);
    expect(await runEvents()).toBe(eventsBefore);
    const real = await backfillInvoiceVat(dataSource, { dryRun: false });
    expect(real).toEqual(dry);
    expect(real[one.workspaceId]).toMatchObject({ changed: 1, skippedLocked: 1 });
  });

  it('changes nothing on a second run, not even a same-value update', async () => {
    const id = await paidRow(one);
    await backfillInvoiceVat(dataSource, { dryRun: false });
    const after = [await stored(id), await version(id)];

    const again = await backfillInvoiceVat(dataSource, { dryRun: false });

    expect(again[one.workspaceId]).toMatchObject({ examined: 1, changed: 0, unchanged: 1 });
    expect([await stored(id), await version(id)]).toEqual(after);
  });

  it('keeps workspaces apart: counts per workspace, --workspace leaves the others', async () => {
    const mine = await paidRow(one);
    const theirs = await paidRow(two);

    const only = await backfillInvoiceVat(dataSource, { dryRun: false, workspaceId: one.workspaceId });

    expect(Object.keys(only)).toEqual([one.workspaceId]);
    expect(await stored(mine)).toMatchObject({ taxSource: TaxSource.PARSED, taxAmount: 26 });
    expect(await stored(theirs)).toMatchObject(STALE);

    const rest = await backfillInvoiceVat(dataSource, { dryRun: false });

    expect(rest[one.workspaceId]).toMatchObject({ changed: 0, unchanged: 1 });
    expect(rest[two.workspaceId]).toMatchObject({ changed: 1 });
    // Its own workspace's rates, not the other's.
    expect(await stored(theirs)).toMatchObject({ taxSource: TaxSource.PARSED, taxAmount: 26, taxRateId: null });
  });

  it('pages through the rows by id', async () => {
    const ids = [await paidRow(one), await paidRow(one), await paidRow(one)];

    const result = await backfillInvoiceVat(dataSource, { dryRun: false, pageSize: 2 });

    expect(result[one.workspaceId]).toMatchObject({ examined: 3, changed: 3 });
    for (const id of ids) expect(await stored(id)).toMatchObject({ taxAmount: 26 });
  });

  it('counts a row that throws, keeps the others and still writes its event', async () => {
    const good = await paidRow(one);
    const bad = await paidRow(one);
    const worse = await paidRow(one);
    await dataSource.query(`
      CREATE FUNCTION fail_one_row() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.id = '${bad}' THEN RAISE EXCEPTION 'locked up'; END IF; RETURN NEW; END $$`);
    await dataSource.query(
      'CREATE TRIGGER fail_one_row BEFORE UPDATE ON transactions FOR EACH ROW EXECUTE FUNCTION fail_one_row()',
    );
    const failures: string[] = [];
    const eventsBefore = await runEvents();
    try {
      const result = await backfillInvoiceVat(dataSource, {
        dryRun: false,
        workspaceId: one.workspaceId,
        onFailure: (_workspace, id) => failures.push(id),
      });
      await recordBackfillRun(dataSource, result);

      expect(failures).toEqual([bad]);
      expect(result[one.workspaceId]).toMatchObject({ examined: 3, changed: 2, failed: 1 });
      expect(await stored(good)).toMatchObject({ taxAmount: 26 });
      expect(await stored(worse)).toMatchObject({ taxAmount: 26 });
      expect(await stored(bad)).toMatchObject({ taxAmount: 36.08 });
      expect(await runEvents()).toBe(eventsBefore + 1);
    } finally {
      await dataSource.query('DROP TRIGGER fail_one_row ON transactions');
      await dataSource.query('DROP FUNCTION fail_one_row()');
    }
    const again = await backfillInvoiceVat(dataSource, { dryRun: false, workspaceId: one.workspaceId });
    expect(again[one.workspaceId]).toMatchObject({ changed: 1, unchanged: 2, failed: 0 });
  });

  it('writes one audit event of counts, with no row in it', async () => {
    await paidRow(one);
    const result = await backfillInvoiceVat(dataSource, { dryRun: false });
    const eventsBefore = await runEvents();

    await recordBackfillRun(dataSource, result);

    expect(await runEvents()).toBe(eventsBefore + 1);
    const events = await dataSource
      .getRepository(AuditEvent)
      .createQueryBuilder('event')
      .where("event.meta ->> 'operation' = 'backfill_invoice_vat'")
      .orderBy('event.createdAt', 'DESC')
      .limit(1)
      .getMany();
    expect(events[0].meta).toMatchObject({
      operation: 'backfill_invoice_vat',
      perWorkspace: { [one.workspaceId]: { examined: 1, changed: 1 } },
    });
    expect(JSON.stringify(events[0])).not.toMatch(/CLIENT ONE|Client One|INV-/);
  });
});
