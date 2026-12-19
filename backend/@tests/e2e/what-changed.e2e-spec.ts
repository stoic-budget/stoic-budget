import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/** The Overview card: categories furthest above and below their usual month. */
describe('What changed (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = {
    owner: `what-changed-owner-${stamp}@example.com`,
    other: `what-changed-other-${stamp}@example.com`,
  };
  let owner: E2eAccount;
  let other: E2eAccount;

  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', account.workspaceId);
  const server = () => app.getHttpServer();
  const now = new Date();
  const monthOf = (back: number) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1)).toISOString().slice(0, 7);

  async function category(name: string): Promise<string> {
    const res = await as(owner, request(server()).post('/categories'))
      .send({ name: `${name} ${stamp}`, type: 'expense' })
      .expect(201);
    return res.body.id;
  }

  /** One expense per month, `back` months before this one: [back, amount]. */
  async function spend(categoryId: string, rows: Array<[number, number]>): Promise<void> {
    for (const [back, amount] of rows) {
      await dataSource.query(
        `INSERT INTO transactions
           (transaction_date, counterparty_name, payment_purpose, transaction_type, workspace_id,
            amount, debit, currency, category_id, is_verified)
         VALUES ($1, 'ACME Store', 'Wireless Buds', 'expense', $2, $3, $3, 'USD', $4, true)`,
        [`${monthOf(back)}-15`, owner.workspaceId, amount, categoryId],
      );
    }
  }

  const whatChanged = async (account: E2eAccount) =>
    (await as(account, request(server()).get('/categories/what-changed')).expect(200)).body;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, emails.owner, 'Member One');
    other = await registerAccount(app, emails.other, 'Member Two');
  });

  afterAll(async () => {
    if (dataSource) {
      await deleteUserByEmail(dataSource, emails.owner);
      await deleteUserByEmail(dataSource, emails.other);
    }
    await app.close();
  });

  it('says there is not enough yet while no category has two full months', async () => {
    const empty = await whatChanged(owner);
    expect(empty).toMatchObject({ enough: false, up: [], down: [], from: null });
  });

  it('ranks the last full month against the usual one, and leaves out what cannot be compared', async () => {
    const takeaways = await category('Takeaways');
    const gym = await category('Gym');
    const rent = await category('Rent');
    const thin = await category('Thin');
    await spend(takeaways, [[4, 35], [3, 35], [2, 35], [1, 90], [0, 500]]);
    await spend(gym, [[4, 60], [3, 60], [2, 60], [1, 20]]);
    await spend(rent, [[4, 800], [3, 800], [2, 800], [1, 800]]);
    await spend(thin, [[1, 50]]);

    const result = await whatChanged(owner);
    expect(result.enough).toBe(true);
    expect(result.month).toBe(monthOf(1));
    expect(result.from).toBe(monthOf(4));
    expect(result.up.map((item: { name: string }) => item.name)).toEqual([`Takeaways ${stamp}`]);
    expect(result.up[0]).toMatchObject({ amount: 90, usual: 48.75 });
    expect(result.down.map((item: { name: string }) => item.name)).toEqual([`Gym ${stamp}`]);
    expect(result.down[0]).toMatchObject({ amount: 20, usual: 50 });
  });

  it('reads only the caller’s workspace', async () => {
    expect(await whatChanged(other)).toMatchObject({ enough: false, up: [], down: [] });
  });
});
