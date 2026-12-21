import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { unassignedBalances } from '../../src/modules/balance/unassigned-rows';
import { Transaction, TransactionType } from '../../src/entities/transaction.entity';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * Two own accounts, 500.00 sent and 497.50 received: linking them can book the
 * 2.50 as a fee that belongs to the pair, so unpairing or deleting a leg takes
 * it away again.
 */
describe('Transfer fee (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `transfer-fee-${Date.now()}@example.com`;
  let owner: E2eAccount;
  let categoryId: string;
  let booked = 0;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  const rows = () => dataSource.getRepository(Transaction);

  /** An expense of `amount`; turned into the incoming leg when `income`. */
  async function leg(merchant: string, amount: number, income = false): Promise<string> {
    booked += 1;
    const statement = await as(request(server()).post('/statements/manual-expense'))
      .field('amount', String(amount))
      .field('currency', 'EUR')
      .field('merchant', `${merchant} ${booked}`)
      .field('categoryId', categoryId)
      .field('date', '2026-12-14')
      .expect(201);
    const listed = await as(
      request(server()).get(`/transactions?statementId=${statement.body.id}`),
    ).expect(200);
    const id = listed.body.data[0].id as string;
    if (income) {
      await rows().update(id, {
        transactionType: TransactionType.INCOME,
        credit: amount,
        debit: null,
      });
    }
    return id;
  }
  const fees = (outgoingId: string) => rows().findBy({ transferFeeOfId: outgoingId });
  const link = (id: string, otherId: string, bookFee: boolean) =>
    as(request(server()).post(`/transactions/${id}/link-transfer`)).send({ otherId, bookFee });

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    owner = await registerAccount(app, email, 'Transfer Fee');
    const categories = await as(request(server()).get('/categories?type=expense')).expect(200);
    categoryId = categories.body[0].id;
  });

  afterAll(async () => {
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('books the difference as a fee on the sent leg, once', async () => {
    const out = await leg('Example Bank - Transfer', 500);
    const inc = await leg('Wise - Top up', 497.5, true);

    await link(out, inc, true).expect(200);

    const [fee] = await fees(out);
    expect(Number(fee.amount)).toBe(2.5);
    expect(fee).toMatchObject({ transactionType: 'expense', currency: 'EUR', walletId: null });
    expect(fee.transferPairId).toBeNull();
  });

  it('takes the fee away when the transfer is unpaired', async () => {
    const out = await leg('Example Bank - Transfer', 300);
    const inc = await leg('Wise - Top up', 297, true);
    await link(out, inc, true).expect(200);
    expect(await fees(out)).toHaveLength(1);

    await as(request(server()).post(`/transactions/${out}/unlink-transfer`)).expect(200);

    expect(await fees(out)).toHaveLength(0);
  });

  it('takes the fee away when the received leg is deleted, and with the sent leg', async () => {
    const out = await leg('Example Bank - Transfer', 200);
    const inc = await leg('Wise - Top up', 198, true);
    await link(out, inc, true).expect(200);

    await as(request(server()).delete(`/transactions/${inc}`)).expect(204);
    expect(await fees(out)).toHaveLength(0);

    const out2 = await leg('Example Bank - Transfer', 100);
    const inc2 = await leg('Wise - Top up', 99, true);
    await link(out2, inc2, true).expect(200);
    await as(request(server()).delete(`/transactions/${out2}`)).expect(204);
    expect(await rows().countBy({ transferFeeOfId: out2 })).toBe(0);
  });

  it('books nothing without being asked, and refuses legs that differ too much or not at all', async () => {
    const out = await leg('Example Bank - Transfer', 500);
    const inc = await leg('Wise - Top up', 497.5, true);
    await link(out, inc, false).expect(200);
    expect(await fees(out)).toHaveLength(0);

    const same = await leg('Example Bank - Transfer', 80);
    const sameIn = await leg('Wise - Top up', 80, true);
    await link(same, sameIn, true).expect(400);
    // Refused before anything is linked.
    expect((await rows().findOneByOrFail({ id: same })).transferPairId).toBeNull();

    const big = await leg('Example Bank - Transfer', 500);
    const bigIn = await leg('Wise - Top up', 300, true);
    await link(big, bigIn, true).expect(400);
  });

  it('leaves the balances as the two legs hold them, and refuses a fee row as a leg', async () => {
    const out = await leg('Example Bank - Transfer', 410);
    const inc = await leg('Wise - Top up', 405.9, true);
    await link(out, inc, false).expect(200);
    const held = async () => JSON.stringify(await unassignedBalances(rows(), owner.workspaceId));
    const before = await held();

    await as(request(server()).post(`/transactions/${out}/unlink-transfer`)).expect(200);
    await link(out, inc, true).expect(200);
    expect(await held()).toBe(before);

    const [fee] = await fees(out);
    const other = await leg('Wise - Top up', 4.1, true);
    await link(fee.id, other, false).expect(400);
  });

  it('books the fee again when a deleted leg is restored', async () => {
    await dataSource.query(`UPDATE users SET role = 'admin' WHERE id = $1`, [owner.userId]);
    const out = await leg('Example Bank - Transfer', 220);
    const inc = await leg('Wise - Top up', 218, true);
    await link(out, inc, true).expect(200);
    await as(request(server()).delete(`/transactions/${inc}`)).expect(204);
    expect(await fees(out)).toHaveLength(0);

    const [event] = await dataSource.query(
      `SELECT id FROM audit_events WHERE entity_id = $1 AND action = 'delete'`,
      [inc],
    );
    await as(request(server()).post(`/audit-events/${event.id}/rollback`)).expect(201);

    expect(await fees(out)).toHaveLength(1);
  });
});
