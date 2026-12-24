/**
 * Integration test — a camt file's unbooked entries and the forecast (#1821),
 * against a real Postgres.
 *
 * A camt.052 report lists a pending debit and an information-only one; the
 * camt.053 that follows books the pending debit as a row of its own. Nothing
 * retires the report's pending row, so the forecast must not take it as money
 * still to go, and an information-only entry is no money at all. A bank-sync
 * pull's pending row (an OFX statement) still counts, since the next pull settles it, and so
 * does a pending row of any statement that is not a camt file.
 */
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { DataSource, type Repository } from 'typeorm';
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
} from '../../src/entities';
import { pendingEvents } from '../../src/modules/forecast/forecast-transactions';
import { parsedRowFields } from '../../src/modules/parsing/helpers/parsed-row-fields.helper';
import type { ParsedTransaction } from '../../src/modules/parsing/interfaces/parsed-statement.interface';
import { parseCamt053 } from '../../src/modules/parsing/parsers/statement-formats.util';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_camt_pending_${process.pid}`;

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

const TODAY = new Date().toISOString().slice(0, 10);
const IBAN = 'DE89370400440532013000';

const entry = (amount: string, status: string, ref: string) =>
  `<Ntry><Amt Ccy="EUR">${amount}</Amt><CdtDbtInd>DBIT</CdtDbtInd>${status}
<BookgDt><Dt>${TODAY}</Dt></BookgDt><AcctSvcrRef>${ref}</AcctSvcrRef>
<NtryDtls><TxDtls><RltdPties><Cdtr><Nm>ACME Store</Nm></Cdtr></RltdPties>
<RmtInf><Ustrd>Wireless Buds</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>`;

const camt = (wrapper: string, inner: string, body: string) =>
  `<?xml version="1.0"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.052.001.08">
<${wrapper}><${inner}><Acct><Id><IBAN>${IBAN}</IBAN></Id><Ccy>EUR</Ccy></Acct>${body}</${inner}></${wrapper}></Document>`;

const PENDING = 50;
const ANNOUNCED = 30;
const HELD_BY_PULL = 15;

describe('camt pending entries and the forecast (real Postgres)', () => {
  vi.setConfig({ testTimeout: 180_000 });

  let dataSource: DataSource;
  let txRepo: Repository<Transaction>;
  let workspaceId: string;
  let userId: string;

  const statement = async (fileType: FileType) =>
    (
      await dataSource.getRepository(Statement).save(
        dataSource.getRepository(Statement).create({
          userId,
          workspaceId,
          fileName: `report.${fileType}`,
          filePath: `/tmp/${randomUUID()}.${fileType}`,
          fileType,
          fileSize: 1,
          fileHash: randomUUID(),
          bankName: BankName.OTHER,
          status: StatementStatus.COMPLETED,
          accountNumber: IBAN,
          currency: 'EUR',
        }),
      )
    ).id;

  /** Stores parsed rows the way statement import does for the fields read here. */
  const store = (statementId: string, rows: ParsedTransaction[]) =>
    Promise.all(
      rows.map(parsed =>
        txRepo.save(
          txRepo.create({
            ...parsedRowFields(parsed),
            workspaceId,
            statementId,
            counterpartyName: parsed.counterpartyName,
            paymentPurpose: parsed.paymentPurpose,
            amount: parsed.debit ?? null,
            debit: parsed.debit ?? null,
            credit: null,
            currency: 'EUR',
            transactionType: TransactionType.EXPENSE,
            isVerified: true,
          }),
        ),
      ),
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

    workspaceId = (
      await dataSource.getRepository(Workspace).save({ name: 'Pending WS', currency: 'EUR' })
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

    const report = parseCamt053(
      camt(
        'BkToCstmrAcctRpt',
        'Rpt',
        entry(String(PENDING), '<Sts><Cd>PDNG</Cd></Sts>', 'HOLD-1') +
          entry(String(ANNOUNCED), '<Sts><Cd>INFO</Cd></Sts>', 'NOTICE-1'),
      ),
    ).transactions;
    await store(await statement(FileType.CAMT), report);
    const booked = parseCamt053(
      camt('BkToCstmrStmt', 'Stmt', entry(String(PENDING), '<Sts><Cd>BOOK</Cd></Sts>', 'HOLD-1')),
    ).transactions;
    await store(await statement(FileType.CAMT), booked);

    const pulled = await statement(FileType.OFX);
    await txRepo.save(
      txRepo.create({
        workspaceId,
        statementId: pulled,
        transactionDate: TODAY as unknown as Date,
        documentNumber: 'acct-1:tx-1',
        counterpartyName: 'ACME Cafe',
        paymentPurpose: 'Coffee',
        amount: HELD_BY_PULL,
        debit: HELD_BY_PULL,
        credit: null,
        currency: 'EUR',
        transactionType: TransactionType.EXPENSE,
        isVerified: true,
        isPending: true,
      }),
    );
  });

  afterAll(async () => {
    await dataSource?.destroy();
    const admin = new Client({ connectionString: scratchUrl('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  });

  it('imports the pending entry as a pending row and no row for the information-only one', async () => {
    const rows = await txRepo.find({ where: { workspaceId }, order: { isPending: 'DESC' } });
    expect(rows.map(row => [row.documentNumber, row.isPending]).sort()).toEqual(
      [
        ['acct-1:tx-1', true],
        ['HOLD-1', false],
        ['HOLD-1', true],
      ].sort(),
    );
  });

  it("takes only the pull's pending row as money gone, never the report's", async () => {
    const events = await pendingEvents(txRepo, workspaceId, TODAY, null, async amount => amount);
    expect(events.map(event => [event.label, event.amount])).toEqual([
      ['ACME Cafe', -HELD_BY_PULL],
    ]);
  });
});
