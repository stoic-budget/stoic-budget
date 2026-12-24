import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { Transaction, TransactionType } from '../../src/entities/transaction.entity';
import { Wallet } from '../../src/entities/wallet.entity';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

const CAFE = 'Example Cafe';
const GROCER = 'Example Grocer';
/** More rows than one page of the transactions list (50) holds. */
const BUSY_MONTH_ROWS = 55;

interface Hit {
  kind: string;
  id: string;
  href: string;
  transaction: { date: string; amount: number; currency: string; account: string | null } | null;
}

/**
 * A search hit names its row's day, amount and account, and opens the
 * transactions list on a page that holds that row.
 */
describe('Search results (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = [`search-results-${stamp}@example.com`, `search-results-other-${stamp}@example.com`];
  let owner: E2eAccount;
  let stranger: E2eAccount;

  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', account.workspaceId);
  const server = () => app.getHttpServer();
  const search = async (account: E2eAccount, q: string): Promise<Hit[]> =>
    (await as(account, request(server()).get(`/search?q=${encodeURIComponent(q)}`)).expect(200))
      .body.results;

  const saveRow = (account: E2eAccount, overrides: Partial<Transaction>) =>
    dataSource.getRepository(Transaction).save({
      workspaceId: account.workspaceId,
      transactionDate: '2026-11-20' as unknown as Date,
      counterpartyName: GROCER,
      paymentPurpose: 'groceries',
      amount: 12,
      debit: 12,
      credit: null,
      currency: 'EUR',
      transactionType: TransactionType.EXPENSE,
      isVerified: true,
      ...overrides,
    } as Transaction);

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, emails[0], 'Member One');
    stranger = await registerAccount(app, emails[1], 'Member Two');
  });

  afterAll(async () => {
    if (dataSource) {
      for (const email of emails) {
        await deleteUserByEmail(dataSource, email);
      }
    }
    await app.close();
  });

  it('names the day, the signed amount with its currency and the account of each hit', async () => {
    const wallet = await dataSource.getRepository(Wallet).save({
      userId: owner.userId,
      workspaceId: owner.workspaceId,
      name: 'Everyday Card',
      currency: 'GBP',
      initialBalance: 0,
      isActive: true,
    } as Wallet);
    // On an account; and booked from a receipt: no statement, no account.
    const onCard = await saveRow(owner, {
      counterpartyName: CAFE,
      transactionDate: '2026-11-12' as unknown as Date,
      amount: 30,
      debit: 30,
      currency: 'GBP',
      walletId: wallet.id,
    });
    const fromReceipt = await saveRow(owner, {
      counterpartyName: CAFE,
      transactionDate: '2026-10-03' as unknown as Date,
      amount: 38.1,
      debit: 38.1,
      currency: 'USD',
    });

    const hits = await search(owner, 'cafe');
    const byId = new Map(hits.map(hit => [hit.id, hit]));

    expect(byId.get(onCard.id)?.transaction).toEqual({
      date: '2026-11-12',
      amount: -30,
      currency: 'GBP',
      account: 'Everyday Card',
    });
    expect(byId.get(fromReceipt.id)?.transaction).toEqual({
      date: '2026-10-03',
      amount: -38.1,
      currency: 'USD',
      account: null,
    });
    // Its own month, not this one: the October row is on October's list.
    const link = new URL(byId.get(fromReceipt.id)?.href ?? '', 'https://app.example.com');
    expect(link.pathname).toBe('/statements/transactions');
    expect(link.searchParams.get('month')).toBe('2026-10');
    expect(link.searchParams.get('focus')).toBe(`transaction:${fromReceipt.id}`);
  });

  it('opens a list whose first page holds the row when rows of other names fill the month', async () => {
    await dataSource.getRepository(Transaction).save(
      Array.from({ length: BUSY_MONTH_ROWS }, (_, index) => ({
        workspaceId: owner.workspaceId,
        transactionDate: `2026-09-${String(10 + (index % 20)).padStart(2, '0')}` as unknown as Date,
        counterpartyName: GROCER,
        paymentPurpose: 'groceries',
        amount: 5,
        debit: 5,
        credit: null,
        currency: 'EUR',
        transactionType: TransactionType.EXPENSE,
        isVerified: true,
      })) as Transaction[],
    );
    // The oldest row of the month: newest first, it would be on page two.
    const target = await saveRow(owner, {
      counterpartyName: 'ACME Store - Wireless Buds',
      transactionDate: '2026-09-01' as unknown as Date,
    });

    const [hit] = (await search(owner, 'wireless')).filter(found => found.id === target.id);
    const link = new URL(hit.href, 'https://app.example.com');
    const month = link.searchParams.get('month');
    expect(month).toBe('2026-09');
    // What the page asks for: its month's bounds, the link's filter, page one of 50.
    const page = await as(owner, request(server()).get('/transactions'))
      .query({
        startDate: `${month}-01`,
        endDate: `${month}-30`,
        q: link.searchParams.get('q'),
        page: 1,
        limit: 50,
      })
      .expect(200);
    expect(page.body.data.map((row: { id: string }) => row.id)).toContain(target.id);

    const unfiltered = await as(owner, request(server()).get('/transactions'))
      .query({ startDate: `${month}-01`, endDate: `${month}-30`, page: 1, limit: 50 })
      .expect(200);
    expect(unfiltered.body.data.map((row: { id: string }) => row.id)).not.toContain(target.id);
  });

  it('never finds a row of another workspace', async () => {
    const theirs = await saveRow(stranger, { counterpartyName: CAFE, amount: 99, debit: 99 });

    const mine = await search(owner, 'cafe');
    expect(mine.map(hit => hit.id)).not.toContain(theirs.id);
    expect(mine.some(hit => hit.transaction?.amount === -99)).toBe(false);
    expect((await search(stranger, 'cafe')).map(hit => hit.id)).toEqual([theirs.id]);
  });
});
