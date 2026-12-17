import { randomUUID } from 'node:crypto';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { AuditEvent } from '../../src/entities/audit-event.entity';
import { Category, CategoryType } from '../../src/entities/category.entity';
import { Payee } from '../../src/entities/payee.entity';
import { BankName, FileType, Statement, StatementStatus } from '../../src/entities/statement.entity';
import { Subscription } from '../../src/entities/subscription.entity';
import { SubscriptionCharge } from '../../src/entities/subscription-charge.entity';
import { Transaction, TransactionType } from '../../src/entities/transaction.entity';
import { Workspace } from '../../src/entities/workspace.entity';
import { WorkspaceMember, WorkspaceRole } from '../../src/entities/workspace-member.entity';
import { SubscriptionDetectionService } from '../../src/modules/subscriptions/subscription-detection.service';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * "This detected subscription is the one I already keep": its payments and its
 * payee go to the kept one, in one database transaction, and detection does
 * not bring it back.
 */
describe('Merging a detected subscription into a kept one (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const accounts: Record<string, E2eAccount> = {};
  let owner: E2eAccount;
  let vendors = 0;

  const server = () => app.getHttpServer();
  const as = (account: E2eAccount, req: request.Test, workspaceId = account.workspaceId) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', workspaceId);

  /** A day of a month counted from this one: `on(-1, 10)` is the 10th of last month. */
  const on = (months: number, day: number): string => {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + months, day))
      .toISOString()
      .slice(0, 10);
  };

  const bankRow = (payee: Payee, day: string, amount: number, over: Partial<Transaction> = {}) =>
    dataSource.getRepository(Transaction).save({
      workspaceId: payee.workspaceId,
      statementId: null,
      transactionDate: day as unknown as Date,
      counterpartyName: payee.name,
      paymentPurpose: payee.name,
      amount,
      debit: amount,
      currency: 'ILS',
      transactionType: TransactionType.EXPENSE,
      isVerified: true,
      payeeId: payee.id,
      ...over,
    });

  /** Charged on the 10th of each of the last `months` months at the bank, and found by detection. */
  async function detected({ currency = 'ILS', amount = 74, months = 4 } = {}) {
    vendors += 1;
    const payee = await dataSource
      .getRepository(Payee)
      .save({ workspaceId: owner.workspaceId, name: `ACME CLOUD LTD ${vendors}` });
    const rows: Transaction[] = [];
    for (let back = months; back >= 1; back -= 1) {
      rows.push(await bankRow(payee, on(-back, 10), amount, { currency }));
    }
    await app.get(SubscriptionDetectionService).runDetection(owner.workspaceId);
    const source = await dataSource
      .getRepository(Subscription)
      .findOneByOrFail({ workspaceId: owner.workspaceId, vendorName: payee.name });
    expect(source.status).toBe('detected');
    return { payee, rows, source };
  }

  /** A subscription kept by hand in dollars, next charged on the 10th of next month. */
  async function kept(body: Record<string, unknown> = {}, account = owner) {
    vendors += 1;
    const res = await as(account, request(server()).post('/subscriptions'))
      .send({
        vendorName: `Cloud plan ${vendors}`,
        amount: 20,
        currency: 'USD',
        frequency: 'monthly',
        nextChargeDate: on(1, 10),
        ...body,
      })
      .expect(201);
    return res.body as { id: string; vendorName: string };
  }

  const recordByHand = async (id: string, chargeDate: string, amount?: number) => {
    const res = await as(owner, request(server()).post(`/subscriptions/${id}/charges`))
      .send({ chargeDate, amount })
      .expect(201);
    return res.body.id as string;
  };

  /** What scanning a receipt books: a row of its own, on the scan's own statement. */
  const receiptRow = async (payee: Payee, day: string, amount: number) => {
    const statement = await dataSource.getRepository(Statement).save({
      userId: owner.userId,
      workspaceId: owner.workspaceId,
      fileName: 'receipt.pdf',
      filePath: '/dev/null',
      fileType: FileType.PDF,
      fileSize: 1,
      fileHash: randomUUID(),
      bankName: BankName.OTHER,
      currency: 'USD',
      status: StatementStatus.COMPLETED,
      parsingDetails: { detectedBy: 'receipt-scan' },
    });
    return bankRow(payee, day, amount, { statementId: statement.id, currency: 'USD' });
  };

  const linkRow = (id: string, transactionId: string) =>
    as(owner, request(server()).post(`/subscriptions/${id}/charges`))
      .send({ transactionId })
      .expect(201);

  const runDetection = () =>
    app.get(SubscriptionDetectionService).runDetection(owner.workspaceId);

  const merge = (sourceId: string, targetId: string, account = owner, workspaceId?: string) =>
    as(account, request(server()).post(`/subscriptions/${sourceId}/merge`), workspaceId).send({
      targetId,
    });

  const details = async (id: string) =>
    (await as(owner, request(server()).get(`/subscriptions/${id}`)).expect(200)).body;

  const chargesOf = (subscriptionId: string) =>
    dataSource
      .getRepository(SubscriptionCharge)
      .find({ where: { subscriptionId }, order: { chargeDate: 'ASC' } });

  const exists = (id: string) => dataSource.getRepository(Subscription).existsBy({ id });

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);
    for (const name of ['owner', 'viewer', 'other']) {
      accounts[name] = await registerAccount(app, `merge-${name}-${stamp}@example.com`, name);
    }
    owner = accounts.owner;
    await dataSource.getRepository(WorkspaceMember).save({
      workspaceId: owner.workspaceId,
      userId: accounts.viewer.userId,
      role: WorkspaceRole.VIEWER,
    });
  });

  afterAll(async () => {
    for (const { email } of Object.values(accounts)) await deleteUserByEmail(dataSource, email);
    await app.close();
  });

  it('moves the payments across currencies, links the one recorded by hand, and keeps the plan', async () => {
    const { source, rows, payee } = await detected();
    const target = await kept();
    const byHand = await recordByHand(target.id, on(-1, 8));
    const before = (await details(target.id)).subscription;

    const res = await merge(source.id, target.id).expect(200);

    expect(res.body).toEqual({ toCheck: 0 });
    const after = await details(target.id);
    const changing = ['lastChargeDate', 'updatedAt'];
    for (const key of Object.keys(before).filter(name => !changing.includes(name))) {
      expect([key, after.subscription[key]]).toEqual([key, before[key]]);
    }
    expect(after.subscription).toMatchObject({
      amount: '20.00',
      currency: 'USD',
      status: 'active',
      riskStatus: 'none',
      lastChargeDate: on(-1, 10),
      nextChargeDate: on(1, 10),
    });
    expect(
      after.charges.map((charge: { transactionId: string }) => charge.transactionId).sort(),
    ).toEqual(rows.map(row => row.id).sort());
    // The hand-recorded payment became the bank's: its row, day, amount and currency.
    expect(after.charges.find((charge: { id: string }) => charge.id === byHand)).toMatchObject({
      transactionId: rows[3].id,
      chargeDate: on(-1, 10),
      amount: '74.00',
      currency: 'ILS',
    });
    expect(after.charges.map((charge: { expectedDate: string }) => charge.expectedDate)).toEqual([
      on(-1, 10),
      on(-2, 10),
      on(-3, 10),
      on(-4, 10),
    ]);
    expect(after.autoLinkPayees).toEqual([{ payeeId: payee.id, name: payee.name, shared: false }]);
    expect(await exists(source.id)).toBe(false);
  });

  it('is on the audit trail of both', async () => {
    const { source } = await detected();
    const target = await kept();
    await merge(source.id, target.id).expect(200);

    const events = dataSource.getRepository(AuditEvent);
    const onTarget = await events.findOneByOrFail({ entityId: target.id, action: 'update' as never });
    expect(onTarget.meta).toMatchObject({
      change: 'merged',
      merged: { id: source.id, name: source.vendorName },
    });
    const onSource = await events.findOneByOrFail({ entityId: source.id, action: 'delete' as never });
    expect(onSource.meta).toMatchObject({
      change: 'merged_into',
      mergedInto: { id: target.id, name: target.vendorName },
    });
  });

  it('is not found again by detection, and the next row of the payee is the kept one’s payment', async () => {
    const { source, payee } = await detected();
    const target = await kept();
    // Renamed by the person: detection goes by the name on the bank rows.
    await as(owner, request(server()).put(`/subscriptions/${source.id}`))
      .send({ vendorName: 'My renamed cloud' })
      .expect(200);
    await dataSource.getRepository(Subscription).update(source.id, { vendorRaw: null });
    await merge(source.id, target.id).expect(200);

    const found = await runDetection();
    expect(found).toEqual([]);

    const next = await bankRow(payee, on(0, 10), 75);
    const charges = await chargesOf(target.id);
    expect(charges.map(charge => charge.transactionId)).toContain(next.id);
    expect(charges).toHaveLength(5);
  });

  it('raises no price change for older payments at another price', async () => {
    const { source } = await detected({ currency: 'USD', amount: 15 });
    const target = await kept();

    await merge(source.id, target.id).expect(200);

    const { subscription, charges } = await details(target.id);
    expect(charges).toHaveLength(4);
    expect(subscription).toMatchObject({ riskStatus: 'none', amount: '20.00' });
  });

  it('leaves a row out when two payments by hand could be it, and says so', async () => {
    const { source, rows } = await detected();
    const target = await kept();
    const first = await recordByHand(target.id, on(-1, 9));
    const second = await recordByHand(target.id, on(-1, 11));

    const res = await merge(source.id, target.id).expect(200);

    expect(res.body).toEqual({ toCheck: 1 });
    const charges = await chargesOf(target.id);
    expect(charges).toHaveLength(5);
    expect(charges.filter(charge => !charge.transactionId).map(charge => charge.id)).toEqual([
      first,
      second,
    ]);
    // It is free to be linked from the card.
    await as(owner, request(server()).patch(`/subscriptions/${target.id}/charges/${first}`))
      .send({ transactionId: rows[3].id })
      .expect(200);
  });

  it('brings what was already recorded on the detected one', async () => {
    const { source, rows } = await detected();
    const target = await kept();
    // A bank row linked by hand, and a payment typed in for a month the bank does not have.
    await as(owner, request(server()).post(`/subscriptions/${source.id}/charges`))
      .send({ transactionId: rows[0].id })
      .expect(201);
    const typed = await recordByHand(source.id, on(-6, 10));

    await merge(source.id, target.id).expect(200);

    const charges = await chargesOf(target.id);
    expect(charges).toHaveLength(5);
    expect(charges[0]).toMatchObject({ id: typed, transactionId: null });
    expect(charges[1].transactionId).toBe(rows[0].id);
  });

  it('does not repeat a payment typed in on the detected one that the kept one has from the bank', async () => {
    const { source, rows } = await detected();
    const target = await kept();
    await as(owner, request(server()).post(`/subscriptions/${target.id}/charges`))
      .send({ transactionId: rows[3].id })
      .expect(201);
    await recordByHand(source.id, on(-1, 9));

    await merge(source.id, target.id).expect(200);

    const charges = await chargesOf(target.id);
    expect(charges.map(charge => charge.transactionId).sort()).toEqual(
      rows.map(row => row.id).sort(),
    );
  });

  it('leaves alone rows that are another’s payment or were refused for either', async () => {
    const { source, rows } = await detected();
    const target = await kept();
    const third = await kept();
    await as(owner, request(server()).post(`/subscriptions/${third.id}/charges`))
      .send({ transactionId: rows[0].id })
      .expect(201);
    for (const [id, row] of [
      [source.id, rows[1]],
      [target.id, rows[2]],
    ] as const) {
      await as(owner, request(server()).post(`/subscriptions/${id}/match-rejections`))
        .send({ transactionId: row.id })
        .expect(201);
    }

    const res = await merge(source.id, target.id).expect(200);

    expect(res.body).toEqual({ toCheck: 0 });
    expect((await chargesOf(target.id)).map(charge => charge.transactionId)).toEqual([rows[3].id]);
    expect((await chargesOf(third.id)).map(charge => charge.transactionId)).toEqual([rows[0].id]);
  });

  it('teaches the payee to a kept one that already has every row', async () => {
    const { source: first, payee } = await detected();
    await as(owner, request(server()).post(`/subscriptions/${first.id}/confirm`)).expect(201);
    await as(owner, request(server()).put(`/subscriptions/${first.id}`))
      .send({ vendorName: 'Clean name' })
      .expect(200);
    // Detection goes by the name, so the renamed vendor is found once more.
    const [again] = await runDetection();
    expect(again.vendorName).toBe(payee.name);

    await merge(again.id, first.id).expect(200);

    const next = await bankRow(payee, on(0, 10), 74);
    const charges = await chargesOf(first.id);
    expect(charges).toHaveLength(5);
    expect(charges[4].transactionId).toBe(next.id);
    expect(await runDetection()).toEqual([]);
  });

  it('links a payment recorded from a receipt to its bank row', async () => {
    const { source, rows } = await detected();
    const target = await kept();
    const shop = await dataSource
      .getRepository(Payee)
      .save({ workspaceId: owner.workspaceId, name: `Receipt shop ${vendors}` });
    const scan = await receiptRow(shop, on(-1, 8), 20);
    const recorded = await linkRow(target.id, scan.id);

    const res = await merge(source.id, target.id).expect(200);

    expect(res.body).toEqual({ toCheck: 0 });
    const charges = await chargesOf(target.id);
    expect(charges.map(charge => charge.transactionId)).toEqual(rows.map(row => row.id));
    expect(charges[3]).toMatchObject({ id: recorded.body.id, amount: '74.00', currency: 'ILS' });
    // The receipt's own payee no longer has a payment here.
    const { autoLinkPayees } = await details(target.id);
    expect(autoLinkPayees.map((rule: { payeeId: string }) => rule.payeeId)).not.toContain(shop.id);
  });

  it('does not add the detected one’s receipt when the bank row is already the payment', async () => {
    const { source, rows } = await detected();
    const target = await kept();
    await linkRow(target.id, rows[3].id);
    const shop = await dataSource
      .getRepository(Payee)
      .save({ workspaceId: owner.workspaceId, name: `Receipt shop ${vendors}` });
    const scan = await receiptRow(shop, on(-1, 9), 20);
    await linkRow(source.id, scan.id);

    await merge(source.id, target.id).expect(200);

    expect((await chargesOf(target.id)).map(charge => charge.transactionId)).toEqual(
      rows.map(row => row.id),
    );
  });

  it('keeps one of two payments typed in on both sides for the same charge', async () => {
    const { source } = await detected();
    const target = await kept();
    const onTarget = await recordByHand(target.id, on(-6, 8));
    const onSource = await recordByHand(source.id, on(-6, 10));
    const other = await recordByHand(source.id, on(-7, 10));

    const res = await merge(source.id, target.id).expect(200);

    expect(res.body).toEqual({ toCheck: 0 });

    const byHand = (await chargesOf(target.id)).filter(charge => !charge.transactionId);
    expect(byHand.map(charge => charge.id)).toEqual([other, onTarget]);
    const events = await dataSource.getRepository(AuditEvent).findBy({ entityId: target.id });
    const merged = events.find(event => event.meta?.change === 'merged');
    expect(merged?.meta).toMatchObject({ dropped: [{ id: onSource }] });
  });

  it('never drops a payment typed in on the detected one that may be another payment', async () => {
    const { source } = await detected({ currency: 'USD', amount: 20 });
    const target = await kept();
    // Far apart in one period, days apart at another price, and two to choose from.
    for (const day of [on(-6, 5), on(-7, 10), on(-8, 9), on(-8, 11)]) {
      await recordByHand(target.id, day);
    }
    const typed = [
      await recordByHand(source.id, on(-8, 10)),
      await recordByHand(source.id, on(-7, 11), 8),
      await recordByHand(source.id, on(-6, 14)),
    ];

    const res = await merge(source.id, target.id).expect(200);

    expect(res.body).toEqual({ toCheck: 3 });
    const ids = (await chargesOf(target.id)).map(charge => charge.id);
    expect(ids).toHaveLength(11);
    expect(ids).toEqual(expect.arrayContaining(typed));
  });

  it('links the detected one’s receipt to the payment typed in, and leaves out one that could be two', async () => {
    const { source } = await detected();
    const target = await kept();
    const shop = await dataSource
      .getRepository(Payee)
      .save({ workspaceId: owner.workspaceId, name: `Receipt shop ${vendors}` });
    const single = await receiptRow(shop, on(-6, 10), 20);
    const either = await receiptRow(shop, on(-7, 10), 20);
    await linkRow(source.id, single.id);
    await linkRow(source.id, either.id);
    const typed = await recordByHand(target.id, on(-6, 8));
    await recordByHand(target.id, on(-7, 9));
    await recordByHand(target.id, on(-7, 11));

    const res = await merge(source.id, target.id).expect(200);

    expect(res.body).toEqual({ toCheck: 1 });
    const charges = await chargesOf(target.id);
    expect(charges).toHaveLength(7);
    expect(charges.find(charge => charge.id === typed)?.transactionId).toBe(single.id);
    expect(charges.map(charge => charge.transactionId)).not.toContain(either.id);
  });

  it('never writes a bank row over a payment typed in at another price days away', async () => {
    const { source, rows } = await detected({ currency: 'USD', amount: 20 });
    const target = await kept();
    const typed = await recordByHand(target.id, on(-1, 16), 8);

    const res = await merge(source.id, target.id).expect(200);

    expect(res.body).toEqual({ toCheck: 1 });
    const charges = await chargesOf(target.id);
    expect(charges.map(charge => charge.transactionId)).toEqual([
      ...rows.slice(0, 3).map(row => row.id),
      null,
    ]);
    expect(charges[3]).toMatchObject({ id: typed, amount: '8.00', chargeDate: on(-1, 16) });
  });

  it.each([
    ['on its own', []],
    ['linked to a payment typed in', [1, 2, 3, 4]],
  ])('takes the next charge from the bank’s day when the kept one has none: %s', async (_, back) => {
    const { source } = await detected();
    const target = await kept({ nextChargeDate: undefined });
    await recordByHand(source.id, on(-7, 3));
    for (const months of back) await recordByHand(source.id, on(-months, 9));
    await dataSource
      .getRepository(Subscription)
      .update(target.id, { nextChargeDate: null, lastChargeDate: null, billingDay: null });

    await merge(source.id, target.id).expect(200);

    const { subscription } = await details(target.id);
    expect(subscription).toMatchObject({
      lastChargeDate: on(-1, 10),
      nextChargeDate: on(0, 10),
    });
  });

  it('remembers every vendor when several merges run at once', async () => {
    const pairs: string[][] = [];
    const workspaces = dataSource.getRepository(Workspace);
    await workspaces.update(owner.workspaceId, { settings: { theme: 'kept' } });
    for (let i = 0; i < 5; i += 1) pairs.push([(await detected()).source.id, (await kept()).id]);

    const answers = await Promise.all(pairs.map(async ([from, to]) => merge(from, to)));

    expect(answers.map(answer => answer.status)).toEqual(pairs.map(() => 200));
    const { settings } = await workspaces.findOneByOrFail({ id: owner.workspaceId });
    expect(settings).toMatchObject({ theme: 'kept' });
    expect(settings?.dismissedSubscriptionVendors).toHaveLength(5);
    expect(await runDetection()).toEqual([]);
  });

  it('waits for a change to the target under way, and goes by what it left', async () => {
    const { source } = await detected();
    const target = await kept();
    const runner = dataSource.createQueryRunner();
    await runner.startTransaction();
    await runner.query(`UPDATE subscriptions SET status = 'cancelled' WHERE id = $1`, [target.id]);
    const merging = merge(source.id, target.id).then(res => res);
    await new Promise(resolve => setTimeout(resolve, 500));
    await runner.commitTransaction();
    await runner.release();

    expect((await merging).status).toBe(400);
    expect(await exists(source.id)).toBe(true);
  });

  it('brings the payees already learned by the detected one', async () => {
    const { source, payee } = await detected();
    const target = await kept();
    const second = await dataSource
      .getRepository(Payee)
      .save({ workspaceId: owner.workspaceId, name: `Other name ${vendors}` });
    await dataSource.query(
      `INSERT INTO subscription_payees (workspace_id, subscription_id, payee_id) VALUES ($1, $2, $3)`,
      [owner.workspaceId, source.id, second.id],
    );

    await merge(source.id, target.id).expect(200);

    const { autoLinkPayees } = await details(target.id);
    expect(autoLinkPayees.map((rule: { payeeId: string }) => rule.payeeId).sort()).toEqual(
      [payee.id, second.id].sort(),
    );
  });

  it('gives the rows the category of the budget the kept one is paid from', async () => {
    const { source, rows } = await detected();
    const category = await dataSource.getRepository(Category).save({
      workspaceId: owner.workspaceId,
      name: `Tools ${vendors}`,
      type: CategoryType.EXPENSE,
    });
    const budget = await as(owner, request(server()).post('/budgets'))
      .send({
        name: 'Tools',
        categoryId: category.id,
        limitAmount: 100,
        periodType: 'monthly',
        currency: 'USD',
      })
      .expect(201);
    const target = await kept({ budgetId: budget.body.id });

    await merge(source.id, target.id).expect(200);

    const row = await dataSource.getRepository(Transaction).findOneByOrFail({ id: rows[3].id });
    expect(row.categoryId).toBe(category.id);
  });

  it('refuses a source that is not detected, and itself or a cancelled one as the target', async () => {
    const { source } = await detected();
    const target = await kept();
    const cancelled = await kept();
    await as(owner, request(server()).put(`/subscriptions/${cancelled.id}`))
      .send({ status: 'cancelled' })
      .expect(200);

    const active = await merge(target.id, cancelled.id).expect(400);
    expect(active.body.error.code).toBe('SUBSCRIPTION_MERGE_SOURCE_NOT_DETECTED');
    for (const id of [source.id, source.id.toUpperCase(), cancelled.id]) {
      const res = await merge(source.id, id).expect(400);
      expect(res.body.error.code).toBe('SUBSCRIPTION_MERGE_TARGET_INVALID');
    }
    expect(await exists(source.id)).toBe(true);
  });

  it('refuses another workspace’s subscription on either side, and a viewer', async () => {
    const { source } = await detected();
    const target = await kept();
    const foreign = await kept({}, accounts.other);

    await merge(source.id, foreign.id).expect(404);
    await merge(source.id, foreign.id, accounts.other).expect(404);
    await merge(source.id, target.id, accounts.viewer, owner.workspaceId).expect(403);

    expect(await exists(source.id)).toBe(true);
    expect(await chargesOf(target.id)).toEqual([]);
    expect(await chargesOf(foreign.id)).toEqual([]);
  });

  it('changes nothing when a late step fails', async () => {
    const { source, rows } = await detected();
    const target = await kept();
    await recordByHand(target.id, on(-1, 8));
    await as(owner, request(server()).post(`/subscriptions/${source.id}/charges`))
      .send({ transactionId: rows[0].id })
      .expect(201);
    const before = [await details(source.id), await details(target.id)];
    // The source is removed after its payments have moved: that is the step that fails.
    await dataSource.query(`
      CREATE FUNCTION refuse_merge_delete() RETURNS trigger AS $$
        BEGIN RAISE EXCEPTION 'refused by the test'; END $$ LANGUAGE plpgsql;
      CREATE TRIGGER refuse_merge_delete BEFORE DELETE ON subscriptions
        FOR EACH ROW EXECUTE FUNCTION refuse_merge_delete();`);
    try {
      await merge(source.id, target.id).expect(500);
    } finally {
      await dataSource.query('DROP FUNCTION refuse_merge_delete() CASCADE');
    }

    expect([await details(source.id), await details(target.id)]).toEqual(before);
  });
});
