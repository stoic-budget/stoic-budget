/**
 * Integration test — a transfer between the user's own accounts in the ledger.
 *
 * The two legs of a pair move cash from one account to the other through the
 * transfers clearing account, whatever category or tax a rule or a hand pick
 * put on them: no income, no expense, no VAT. Pairing a row already booked,
 * or unlinking one, queues it again (the dirty trigger watches the pair) and
 * the repost arrives as a reversal pair. A pair of one, a reimbursement and
 * an investment contribution keep their category posting. The clearing
 * account is left out of FX revaluation. Real services and migrations, a
 * scratch database next to DATABASE_URL; only the rate lookup is stubbed.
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
  LedgerAccount,
  LedgerAccountType,
  NormalBalance,
  Statement,
  StatementStatus,
  Transaction,
  TransactionType,
  TransferPairKind,
  User,
  Workspace,
} from '../../src/entities';
import { LedgerDirtyOnTransferPair1789541150000 } from '../../src/migrations/1789541150000-LedgerDirtyOnTransferPair';
import { AuditService } from '../../src/modules/audit/audit.service';
import { ExchangeRatesService } from '../../src/modules/exchange-rates/exchange-rates.service';
import { LedgerAccountsService } from '../../src/modules/ledger/ledger-accounts.service';
import { LEDGER_ACCOUNT_CODES } from '../../src/modules/ledger/ledger-default-accounts';
import { LedgerPostingService } from '../../src/modules/ledger/ledger-posting.service';
import { LedgerReportsService } from '../../src/modules/ledger/ledger-reports.service';
import { LedgerRevaluationService } from '../../src/modules/ledger/ledger-revaluation.service';
import { LedgerSyncService } from '../../src/modules/ledger/ledger-sync.service';
import { LedgerSyncQueue } from '../../src/modules/ledger/queue/ledger-sync.queue';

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
/** USD -> EUR by day: the transfer's day, and the revaluation day a dollar is worth less. */
const USD_EUR: Record<string, number> = { '2026-03-10': 0.90909091, '2026-03-31': 0.8 };

interface Books {
  workspaceId: string;
  checking: string;
  savings: string;
  dollars: string;
  category: Record<string, string>;
}

describe('ledger: transfers between own accounts (real Postgres)', () => {
  vi.setConfig({ testTimeout: 60_000 });

  let dataSource: DataSource;
  let posting: LedgerPostingService;
  let accounts: LedgerAccountsService;
  let revaluation: LedgerRevaluationService;
  let txRepo: Repository<Transaction>;
  let userId: string;
  let books: Books;
  let system: Record<string, string>;

  const query = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
    dataSource.query(sql, params) as Promise<T[]>;

  /** A workspace with the ledger on, a checking and a savings account in EUR and one in USD. */
  async function openBooks(beforeChart?: (workspaceId: string) => Promise<void>): Promise<Books> {
    const workspace = await dataSource
      .getRepository(Workspace)
      .save({ name: 'Transfers WS', currency: 'EUR', ledgerBaseCurrency: 'EUR' });
    const workspaceId = workspace.id;
    const userRepo = dataSource.getRepository(User);
    const user = await userRepo.save(
      userRepo.create({
        email: `member-${randomUUID()}@example.com`,
        passwordHash: 'x',
        name: 'Member One',
        workspaceId,
      }),
    );
    userId = user.id;
    await beforeChart?.(workspaceId);

    const statementRepo = dataSource.getRepository(Statement);
    const statement = async (accountNumber: string, currency: string) =>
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
            currency,
            statementDateFrom: new Date('2026-01-01T00:00:00'),
          }),
        )
      ).id;

    const categoryRepo = dataSource.getRepository(Category);
    const addCategory = async (name: string, type: CategoryType) =>
      (await categoryRepo.save(categoryRepo.create({ workspaceId, userId: user.id, name, type })))
        .id;
    return {
      workspaceId,
      checking: await statement('ACME-CHECKING-01', 'EUR'),
      savings: await statement('ACME-SAVINGS-02', 'EUR'),
      dollars: await statement('ACME-DOLLARS-03', 'USD'),
      category: {
        bankTransfers: await addCategory('Bank transfers', CategoryType.EXPENSE),
        otherIncome: await addCategory('Other income', CategoryType.INCOME),
        workTrip: await addCategory('Work trip', CategoryType.EXPENSE),
      },
    };
  }

  const row = async (fields: Partial<Transaction>, on: Books = books): Promise<string> =>
    (
      await txRepo.save(
        txRepo.create({
          workspaceId: on.workspaceId,
          transactionDate: new Date('2026-03-10T00:00:00'),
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
  const transferLegs = async (pair: Partial<Transaction>, on: Books = books) => ({
    out: await row(
      {
        transactionType: TransactionType.EXPENSE,
        debit: AMOUNT,
        statementId: on.checking,
        categoryId: on.category.bankTransfers,
        ...pair,
      },
      on,
    ),
    in: await row(
      {
        transactionType: TransactionType.INCOME,
        credit: AMOUNT,
        statementId: on.savings,
        categoryId: on.category.otherIncome,
        ...pair,
      },
      on,
    ),
  });

  const postAll = async (ids: string[], on: Books = books) => {
    const outcomes = [];
    for (const id of ids) {
      outcomes.push((await posting.postTransaction(on.workspaceId, id)).status);
    }
    return outcomes;
  };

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
    (await dataSource.getRepository(Category).findOneByOrFail({ id: categoryId }))
      .ledgerAccountId ?? '';

  const isDirty = async (id: string) =>
    (
      await query<{ d: boolean }>('SELECT "ledger_dirty" AS d FROM "transactions" WHERE "id" = $1', [
        id,
      ])
    )[0].d;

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
        LedgerRevaluationService,
        LedgerSyncService,
        LedgerReportsService,
        { provide: LedgerSyncQueue, useValue: { enqueue: vi.fn() } },
        { provide: AuditService, useValue: { createEvent: vi.fn().mockResolvedValue(undefined) } },
        {
          provide: ExchangeRatesService,
          useValue: {
            getRateQuote: vi.fn(async (from: string, to: string, date: string) =>
              from === 'USD' && to === 'EUR' && USD_EUR[date]
                ? { rate: USD_EUR[date], rateDate: date, stale: false }
                : null,
            ),
          },
        },
        ...ENTITIES.map(entity => ({
          provide: getRepositoryToken(entity),
          useValue: dataSource.getRepository(entity),
        })),
      ],
    }).compile();
    posting = moduleRef.get(LedgerPostingService);
    accounts = moduleRef.get(LedgerAccountsService);
    revaluation = moduleRef.get(LedgerRevaluationService);
    txRepo = dataSource.getRepository(Transaction);

    books = await openBooks();
    system = await accounts.systemAccountIds(books.workspaceId);
  }, HOOK_TIMEOUT);

  afterAll(async () => {
    await dataSource?.destroy();
    await admin(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
  }, HOOK_TIMEOUT);

  it('books a categorised pair cash to cash through the transfers account, with no income or expense', async () => {
    const legs = await transferLegs({ transferPairId: randomUUID() });
    expect(await postAll([legs.out, legs.in])).toEqual(['posted', 'posted']);
    const ids = [legs.out, legs.in];

    const byType = await balancesByType(ids);
    expect(byType.income).toBeUndefined();
    expect(byType.expense).toBeUndefined();
    // Each leg goes through the transfers account; together they net to zero.
    const transfers = system[LEDGER_ACCOUNT_CODES.TRANSFERS];
    expect(await accountBalance([legs.out], transfers)).toBe(`${AMOUNT}.00`);
    expect(await accountBalance([legs.in], transfers)).toBe(`-${AMOUNT}.00`);
    expect(await accountBalance(ids, transfers)).toBe('0.00');
    expect(await accountBalance(ids, system[LEDGER_ACCOUNT_CODES.SUSPENSE])).toBe('0.00');

    // The clearing lines carry no category: the legs' categories are ignored.
    const categorised = await query<{ n: string }>(
      `SELECT count(*) AS n FROM "journal_lines" l JOIN "journal_entries" e ON e."id" = l."entry_id"
        WHERE e."source_transaction_id" = ANY($1) AND l."category_id" IS NOT NULL`,
      [ids],
    );
    expect(Number(categorised[0].n)).toBe(0);
  });

  it('books no VAT on a transfer leg that carries a tax amount', async () => {
    const legs = await transferLegs({ transferPairId: randomUUID(), taxAmount: 21 });
    const ids = [legs.out, legs.in];
    await postAll(ids);
    expect(await accountBalance(ids, system[LEDGER_ACCOUNT_CODES.VAT_RECEIVABLE])).toBe('0.00');
    expect(await accountBalance(ids, system[LEDGER_ACCOUNT_CODES.VAT_PAYABLE])).toBe('0.00');
    expect(await accountBalance([legs.out], system[LEDGER_ACCOUNT_CODES.TRANSFERS])).toBe(
      `${AMOUNT}.00`,
    );
  });

  it('keeps the category posting of a pair of one: there is no other leg to net against', async () => {
    const lone = await row({
      transactionType: TransactionType.EXPENSE,
      debit: AMOUNT,
      statementId: books.checking,
      categoryId: books.category.bankTransfers,
      transferPairId: randomUUID(),
      transferPairKind: TransferPairKind.TRANSFER,
    });
    expect(await postAll([lone])).toEqual(['posted']);
    expect((await balancesByType([lone])).expense).toBe(`${AMOUNT}.00`);
    expect(await accountBalance([lone], system[LEDGER_ACCOUNT_CODES.TRANSFERS])).toBe('0.00');
  });

  it('reposts a booked row when it becomes a pair, and again when it is unlinked', async () => {
    const legs = await transferLegs({});
    const ids = [legs.out, legs.in];
    await postAll(ids);
    expect((await balancesByType(ids)).expense).toBe(`${AMOUNT}.00`);
    expect(await isDirty(legs.out)).toBe(false);

    await txRepo.update(ids, { transferPairId: randomUUID() });
    expect(await isDirty(legs.out)).toBe(true);
    expect(await isDirty(legs.in)).toBe(true);
    expect(await postAll(ids)).toEqual(['reposted', 'reposted']);
    const paired = await balancesByType(ids);
    expect(paired.expense).toBe('0.00');
    expect(paired.income).toBe('0.00');

    await txRepo.update(ids, { transferPairId: null });
    expect(await isDirty(legs.out)).toBe(true);
    expect(await postAll([legs.out])).toEqual(['reposted']);
    expect((await balancesByType([legs.out])).expense).toBe(`${AMOUNT}.00`);
  });

  it('keeps the category posting of a reimbursement pair and an investment contribution', async () => {
    const reimbursement = await transferLegs({
      transferPairId: randomUUID(),
      transferPairKind: TransferPairKind.REIMBURSEMENT,
      categoryId: books.category.workTrip,
    });
    const investment = await row({
      transactionType: TransactionType.EXPENSE,
      debit: AMOUNT,
      statementId: books.checking,
      categoryId: books.category.bankTransfers,
      transferPairId: randomUUID(),
      transferPairKind: TransferPairKind.INVESTMENT,
    });
    const ids = [reimbursement.out, reimbursement.in, investment];
    expect(await postAll(ids)).toEqual(['posted', 'posted', 'posted']);
    expect(await accountBalance(ids, system[LEDGER_ACCOUNT_CODES.TRANSFERS])).toBe('0.00');
    const workTrip = await categoryAccount(books.category.workTrip);
    // Paid out and paid back on the same category: it nets to zero there.
    expect(await accountBalance([reimbursement.out], workTrip)).toBe(`${AMOUNT}.00`);
    expect(await accountBalance([reimbursement.out, reimbursement.in], workTrip)).toBe('0.00');
    expect(
      await accountBalance([investment], await categoryAccount(books.category.bankTransfers)),
    ).toBe(`${AMOUNT}.00`);
  });

  it('queues booked transfer legs once on migration, and leaves a reimbursement alone', async () => {
    const transfer = await transferLegs({ transferPairId: randomUUID() });
    const reimbursement = await transferLegs({
      transferPairId: randomUUID(),
      transferPairKind: TransferPairKind.REIMBURSEMENT,
    });
    const ids = [transfer.out, transfer.in, reimbursement.out, reimbursement.in];
    await postAll(ids);
    for (const id of ids) {
      expect(await isDirty(id)).toBe(false);
    }

    const runner = dataSource.createQueryRunner();
    try {
      await new LedgerDirtyOnTransferPair1789541150000().up(runner);
    } finally {
      await runner.release();
    }
    expect(await isDirty(transfer.out)).toBe(true);
    expect(await isDirty(transfer.in)).toBe(true);
    expect(await isDirty(reimbursement.out)).toBe(false);
    expect(await isDirty(reimbursement.in)).toBe(false);
    // Reposting an already-moved leg books nothing new.
    expect(await postAll([transfer.out, transfer.in])).toEqual(['unchanged', 'unchanged']);
  });

  it('books a transfer to Suspense when a user account already holds the transfers code', async () => {
    const taken = await openBooks(async workspaceId => {
      const repo = dataSource.getRepository(LedgerAccount);
      await repo.save(
        repo.create({
          workspaceId,
          code: LEDGER_ACCOUNT_CODES.TRANSFERS,
          name: 'My own transfers',
          accountType: LedgerAccountType.ASSET,
          normalBalance: NormalBalance.DEBIT,
          isPostable: true,
          isSystem: false,
          position: 9,
        }),
      );
    });
    const takenSystem = await accounts.systemAccountIds(taken.workspaceId);
    expect(takenSystem[LEDGER_ACCOUNT_CODES.TRANSFERS]).toBeUndefined();

    const legs = await transferLegs({ transferPairId: randomUUID() }, taken);
    const ids = [legs.out, legs.in];
    expect(await postAll(ids, taken)).toEqual(['posted', 'posted']);
    const byType = await balancesByType(ids);
    expect(byType.income).toBeUndefined();
    expect(byType.expense).toBeUndefined();
    expect(await accountBalance([legs.out], takenSystem[LEDGER_ACCOUNT_CODES.SUSPENSE])).toBe(
      `${AMOUNT}.00`,
    );
  });

  it('leaves the transfers account out of FX revaluation: only the dollar cash is revalued', async () => {
    const fx = await openBooks();
    const pairId = randomUUID();
    const out = await row(
      {
        transactionType: TransactionType.EXPENSE,
        amount: 100,
        debit: 100,
        statementId: fx.checking,
        transferPairId: pairId,
      },
      fx,
    );
    const into = await row(
      {
        transactionType: TransactionType.INCOME,
        amount: 110,
        credit: 110,
        currency: 'USD',
        statementId: fx.dollars,
        transferPairId: pairId,
      },
      fx,
    );
    expect(await postAll([out, into], fx)).toEqual(['posted', 'posted']);

    // USD 110 booked at 100.00 EUR, worth 88.00 EUR on the 31st: a real loss of 12.
    const result = await revaluation.revalue(fx.workspaceId, userId, '2026-03-31');
    expect(result.status).toBe('posted');
    const booked = (result as { revaluation: { gain: string; loss: string } }).revaluation;
    expect(booked.gain).toBe('0.00');
    expect(booked.loss).toBe('12.00');
  });
});
