/**
 * Integration test — a transfer between the user's own accounts in the ledger.
 *
 * The two legs of a pair move cash from one account to the other through the
 * transfers clearing account, whatever category a rule or a hand pick put on
 * them: no income, no expense. Pairing a row already booked, or unlinking
 * one, queues it again (the dirty trigger watches the pair) and the repost
 * arrives as a reversal pair. Reimbursement and investment pairs keep their
 * category posting. Real services and migrations, a scratch database next to
 * DATABASE_URL; no exchange rate is needed (everything is in EUR).
 */
import { randomUUID } from 'node:crypto';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Test } from '@nestjs/testing';
import { Client } from 'pg';
import { DataSource, type Repository } from 'typeorm';

import * as entityIndex from '../../src/entities';
import {
  BankName,
  Category,
  CategoryType,
  FileType,
  Statement,
  StatementStatus,
  Transaction,
  TransactionType,
  TransferPairKind,
  User,
  Workspace,
} from '../../src/entities';
import { ExchangeRatesService } from '../../src/modules/exchange-rates/exchange-rates.service';
import { LedgerAccountsService } from '../../src/modules/ledger/ledger-accounts.service';
import { LEDGER_ACCOUNT_CODES } from '../../src/modules/ledger/ledger-default-accounts';
import { LedgerPostingService } from '../../src/modules/ledger/ledger-posting.service';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `seneca_ledger_transfer_pairs_${process.pid}`;
const HOOK_TIMEOUT = 180_000;

function scratchUrl(database: string): string {
  const url = new URL(BASE_URL);
  url.pathname = `/${database}`;
  return url.toString();
}

async function admin(sql: string): Promise<void> {
  const client = new Client({ connectionString: scratchUrl('postgres') });
  await client.connect();
  await client.query(sql);
  await client.end();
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

const AMOUNT = 1000;

describe('ledger: transfers between own accounts (real Postgres)', () => {
  vi.setConfig({ testTimeout: 60_000 });

  let dataSource: DataSource;
  let posting: LedgerPostingService;
  let txRepo: Repository<Transaction>;
  let workspaceId: string;
  let checking: string;
  let savings: string;
  let system: Record<string, string>;
  const category: Record<string, string> = {};

  const query = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
    dataSource.query(sql, params) as Promise<T[]>;

  const row = async (fields: Partial<Transaction>): Promise<string> =>
    (
      await txRepo.save(
        txRepo.create({
          workspaceId,
          transactionDate: new Date('2026-03-10'),
          counterpartyName: 'Member One',
          paymentPurpose: 'Own transfer',
          currency: 'EUR',
          amount: AMOUNT,
          isVerified: true,
          ...fields,
        }),
      )
    ).id;

  /** Both legs: out of checking (a rule filed it as an expense), into savings (as income). */
  const transferLegs = async (pair: Partial<Transaction>) => ({
    out: await row({
      transactionType: TransactionType.EXPENSE,
      debit: AMOUNT,
      statementId: checking,
      categoryId: category.bankTransfers,
      ...pair,
    }),
    in: await row({
      transactionType: TransactionType.INCOME,
      credit: AMOUNT,
      statementId: savings,
      categoryId: category.otherIncome,
      ...pair,
    }),
  });

  /** Base debits minus credits per account type, over the entries of the given rows. */
  async function balancesByType(ids: string[]): Promise<Record<string, string>> {
    const rows = await query<{ type: string; balance: string }>(
      `SELECT a."account_type" AS type,
              sum(l."base_debit" - l."base_credit")::numeric(15,2) AS balance
         FROM "journal_lines" l
         JOIN "journal_entries" e ON e."id" = l."entry_id"
         JOIN "ledger_accounts" a ON a."id" = l."account_id"
        WHERE e."source_transaction_id" = ANY($1) AND e."status" <> 'draft'
        GROUP BY a."account_type"`,
      [ids],
    );
    return Object.fromEntries(rows.map(r => [r.type, r.balance]));
  }

  async function accountBalance(ids: string[], accountId: string): Promise<string> {
    const [result] = await query<{ balance: string }>(
      `SELECT coalesce(sum(l."base_debit" - l."base_credit"), 0)::numeric(15,2) AS balance
         FROM "journal_lines" l JOIN "journal_entries" e ON e."id" = l."entry_id"
        WHERE e."source_transaction_id" = ANY($1) AND l."account_id" = $2
          AND e."status" <> 'draft'`,
      [ids, accountId],
    );
    return result.balance;
  }

  /** The ledger account a category books to (opened on its first posting). */
  const categoryAccount = async (categoryId: string): Promise<string> =>
    (await dataSource.getRepository(Category).findOneByOrFail({ id: categoryId, workspaceId }))
      .ledgerAccountId ?? '';

  const isDirty = async (id: string) =>
    (await query<{ d: boolean }>('SELECT "ledger_dirty" AS d FROM "transactions" WHERE "id" = $1', [id]))[0].d;

  beforeAll(async () => {
    await admin(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin(`CREATE DATABASE ${SCRATCH_DB}`);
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
        LedgerPostingService,
        LedgerAccountsService,
        { provide: ExchangeRatesService, useValue: { getRateQuote: vi.fn(async () => null) } },
        ...ENTITIES.map(entity => ({
          provide: getRepositoryToken(entity),
          useValue: dataSource.getRepository(entity),
        })),
      ],
    }).compile();
    posting = moduleRef.get(LedgerPostingService);
    txRepo = dataSource.getRepository(Transaction);

    const workspace = await dataSource
      .getRepository(Workspace)
      .save({ name: 'Transfers WS', currency: 'EUR', ledgerBaseCurrency: 'EUR' });
    workspaceId = workspace.id;
    const userRepo = dataSource.getRepository(User);
    const user = await userRepo.save(
      userRepo.create({
        email: `member-${randomUUID()}@example.com`,
        passwordHash: 'x',
        name: 'Member One',
        workspaceId,
      }),
    );

    const statementRepo = dataSource.getRepository(Statement);
    const statement = async (accountNumber: string) =>
      (
        await statementRepo.save(
          statementRepo.create({
            userId: user.id,
            workspaceId,
            fileName: `${accountNumber}.pdf`,
            filePath: `/tmp/${accountNumber}.pdf`,
            fileType: FileType.PDF,
            fileSize: 1,
            fileHash: randomUUID(),
            bankName: BankName.OTHER,
            status: StatementStatus.COMPLETED,
            accountNumber,
            currency: 'EUR',
            statementDateFrom: new Date('2026-01-01'),
          }),
        )
      ).id;
    checking = await statement('ACME-CHECKING-01');
    savings = await statement('ACME-SAVINGS-02');

    const categoryRepo = dataSource.getRepository(Category);
    const addCategory = async (name: string, type: CategoryType) =>
      (await categoryRepo.save(categoryRepo.create({ workspaceId, userId: user.id, name, type }))).id;
    category.bankTransfers = await addCategory('Bank transfers', CategoryType.EXPENSE);
    category.otherIncome = await addCategory('Other income', CategoryType.INCOME);
    category.workTrip = await addCategory('Work trip', CategoryType.EXPENSE);

    system = await moduleRef.get(LedgerAccountsService).systemAccountIds(workspaceId);
  }, HOOK_TIMEOUT);

  afterAll(async () => {
    await dataSource?.destroy();
    await admin(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
  }, HOOK_TIMEOUT);

  it('books a categorised pair cash to cash through the transfers account, with no income or expense', async () => {
    const legs = await transferLegs({ transferPairId: randomUUID() });
    for (const id of [legs.out, legs.in]) {
      expect((await posting.postTransaction(workspaceId, id)).status).toBe('posted');
    }
    const ids = [legs.out, legs.in];

    const byType = await balancesByType(ids);
    expect(byType.income).toBeUndefined();
    expect(byType.expense).toBeUndefined();
    expect(await accountBalance(ids, system[LEDGER_ACCOUNT_CODES.TRANSFERS])).toBe('0.00');
    expect(await accountBalance(ids, system[LEDGER_ACCOUNT_CODES.SUSPENSE])).toBe('0.00');

    // The clearing lines carry no category: the legs' categories are ignored.
    const categorised = await query<{ n: string }>(
      `SELECT count(*) AS n FROM "journal_lines" l JOIN "journal_entries" e ON e."id" = l."entry_id"
        WHERE e."source_transaction_id" = ANY($1) AND l."category_id" IS NOT NULL`,
      [ids],
    );
    expect(Number(categorised[0].n)).toBe(0);
  });

  it('reposts a booked row when it becomes a pair, and again when it is unlinked', async () => {
    const legs = await transferLegs({});
    const ids = [legs.out, legs.in];
    for (const id of ids) {
      await posting.postTransaction(workspaceId, id);
    }
    expect((await balancesByType(ids)).expense).toBe(`${AMOUNT}.00`);
    expect(await isDirty(legs.out)).toBe(false);

    const pairId = randomUUID();
    await txRepo.update(ids, { transferPairId: pairId });
    expect(await isDirty(legs.out)).toBe(true);
    expect(await isDirty(legs.in)).toBe(true);
    for (const id of ids) {
      expect((await posting.postTransaction(workspaceId, id)).status).toBe('reposted');
    }
    const paired = await balancesByType(ids);
    expect(paired.expense).toBe('0.00');
    expect(paired.income).toBe('0.00');

    await txRepo.update(ids, { transferPairId: null });
    expect(await isDirty(legs.out)).toBe(true);
    expect((await posting.postTransaction(workspaceId, legs.out)).status).toBe('reposted');
    expect((await balancesByType([legs.out])).expense).toBe(`${AMOUNT}.00`);
  });

  it('keeps the category posting of a reimbursement pair and an investment contribution', async () => {
    const reimbursement = await transferLegs({
      transferPairId: randomUUID(),
      transferPairKind: TransferPairKind.REIMBURSEMENT,
      categoryId: category.workTrip,
    });
    const investment = await row({
      transactionType: TransactionType.EXPENSE,
      debit: AMOUNT,
      statementId: checking,
      categoryId: category.bankTransfers,
      transferPairId: randomUUID(),
      transferPairKind: TransferPairKind.INVESTMENT,
    });
    const ids = [reimbursement.out, reimbursement.in, investment];
    for (const id of ids) {
      expect((await posting.postTransaction(workspaceId, id)).status).toBe('posted');
    }
    expect(await accountBalance(ids, system[LEDGER_ACCOUNT_CODES.TRANSFERS])).toBe('0.00');
    const workTrip = await categoryAccount(category.workTrip);
    // Paid out and paid back on the same category: it nets to zero there.
    expect(await accountBalance([reimbursement.out], workTrip)).toBe(`${AMOUNT}.00`);
    expect(await accountBalance([reimbursement.out, reimbursement.in], workTrip)).toBe('0.00');
    expect(await accountBalance([investment], await categoryAccount(category.bankTransfers))).toBe(
      `${AMOUNT}.00`,
    );
  });
});
