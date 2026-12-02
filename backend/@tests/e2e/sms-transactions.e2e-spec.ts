vi.mock('franc', () => ({
  franc: () => 'und',
}));

import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { BankName, FileType, Statement, StatementStatus } from '../../src/entities/statement.entity';
import { Transaction } from '../../src/entities/transaction.entity';
import { User } from '../../src/entities/user.entity';
import { StatementProcessingService } from '../../src/modules/parsing/services/statement-processing.service';
import { SmsTransactionService } from '../../src/modules/statements/sms-transaction.service';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

// Invented messages in the shape banks send them.
const SHOP = 'ACME Store';
const TAIL = '0001';
const ACCOUNT_NUMBER = `4000 0000 0000 ${TAIL}`;
const SPEND = `Rs.450.00 debited from A/c XX${TAIL} on 29-11-26 at ${SHOP}. Avl Bal Rs 9,550.00`;
const INCOME = 'Rs 2,000.00 credited to A/c XX0002 by VPA member.one@okbank on 28-11-26';
const OTP = 'OTP for txn of Rs 500.00 at ACME Store is 482913. Do not share it.';

describe('Transactions from bank text messages (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let processing: StatementProcessingService;
  let owner: E2eAccount;
  let walletId: string;
  let ruleCategoryId: string;
  const email = `sms-e2e-${Date.now()}@example.com`;
  const qifPath = path.join(os.tmpdir(), `sms-e2e-${randomUUID()}.qif`);

  const server = () => app.getHttpServer();
  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const paste = (text: string, extra: Record<string, unknown> = {}) =>
    as(request(server()).post('/statements/sms')).send({ text, ...extra });
  const rowOf = (id: string) =>
    dataSource.getRepository(Transaction).findOneByOrFail({ id, workspaceId: owner.workspaceId });

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    processing = moduleFixture.get(StatementProcessingService);
    owner = await registerAccount(app, email, 'Member One');

    const wallet = await as(request(server()).post('/wallets'))
      .send({ name: 'Everyday card', currency: 'INR', accountNumber: ACCOUNT_NUMBER })
      .expect(201);
    walletId = wallet.body.id;

    const categories = await as(request(server()).get('/categories?type=expense')).expect(200);
    ruleCategoryId = categories.body[1].id;
    await as(request(server()).post('/categorization-rules'))
      .send({
        name: 'ACME is a shop',
        conditions: [{ field: 'counterparty_name', operator: 'contains', value: 'acme store' }],
        result: { categoryId: ruleCategoryId },
      })
      .expect(201);
  }, 180_000);

  afterAll(async () => {
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await fs.promises.rm(qifPath, { force: true });
    await app?.close();
  }, 60_000);

  it('books a spend on the card it names, filed by the rule, waiting in Review', async () => {
    const res = await paste(SPEND).expect(201);
    expect(res.body.skipped).toEqual([]);
    expect(res.body.created).toEqual([
      expect.objectContaining({
        index: 0,
        amount: 450,
        currency: 'INR',
        direction: 'debit',
        date: '2026-11-29',
        merchant: SHOP,
        walletId,
        walletName: 'Everyday card',
      }),
    ]);
    const row = await rowOf(res.body.created[0].transactionId);
    expect(row).toMatchObject({
      walletId,
      categoryId: ruleCategoryId,
      isVerified: false,
      transactionType: 'expense',
      counterpartyName: SHOP,
      // The balance is hidden: every member who sees the row sees its purpose.
      paymentPurpose: SPEND.replace('9,550.00', '•••'),
    });
    expect(Number(row.debit)).toBe(450);

    const inbox = await as(request(server()).get('/review-inbox')).expect(200);
    expect(JSON.stringify(inbox.body)).toContain(row.id);
  });

  it('books money received as income with no account when no card fits', async () => {
    const res = await paste(INCOME).expect(201);
    expect(res.body.created[0]).toMatchObject({
      direction: 'credit',
      merchant: 'member one',
      walletId: null,
    });
    const row = await rowOf(res.body.created[0].transactionId);
    expect(row.transactionType).toBe('income');
    expect(Number(row.credit)).toBe(2000);
  });

  it('books the same message once, and keeps no trace of a one-time code', async () => {
    const statementsBefore = await dataSource
      .getRepository(Statement)
      .countBy({ workspaceId: owner.workspaceId });
    const res = await paste(`${SPEND}\n\n${OTP}`).expect(201);
    expect(res.body.created).toEqual([]);
    expect(res.body.skipped).toEqual([
      { index: 0, reason: 'duplicate', transactionId: expect.any(String) },
      { index: 1, reason: 'otp' },
    ]);
    expect(
      await dataSource.getRepository(Statement).countBy({ workspaceId: owner.workspaceId }),
    ).toBe(statementsBefore);
    const kept = await dataSource.query(
      'SELECT count(*)::int AS n FROM transactions WHERE workspace_id = $1 AND payment_purpose LIKE $2',
      [owner.workspaceId, '%482913%'],
    );
    expect(kept[0].n).toBe(0);
  });

  it('refuses an account of another currency, and one not in the workspace', async () => {
    const res = await paste('Spent USD 12.00 at ACME Store', { walletId }).expect(201);
    expect(res.body.skipped).toEqual([{ index: 0, reason: 'wallet_currency' }]);
    await paste(SPEND, { walletId: randomUUID() }).expect(404);
  });

  describe('with the bank statement of the same card', () => {
    let dollarCard: string;
    let bakeryRowId: string;
    let cafeRowId: string;
    let statementRows: Transaction[];

    beforeAll(async () => {
      // A QIF file names no currency and is read as dollars: dollar cards for these.
      dollarCard = (
        await as(request(server()).post('/wallets'))
          .send({ name: 'Travel card', currency: 'USD', accountNumber: '4000 0000 0000 0003' })
          .expect(201)
      ).body.id;
      await as(request(server()).post('/wallets'))
        .send({ name: 'Second card', currency: 'USD', accountNumber: '4000 0000 0000 0004' })
        .expect(201);
      const cafe = await paste(
        'USD 1,250.00 debited from A/c XX0003 on 27-11-26 at Example Cafe',
      ).expect(201);
      expect(cafe.body.created[0]).toMatchObject({ walletId: dollarCard, repeatsBankRow: false });
      cafeRowId = cafe.body.created[0].transactionId;
      // The same price paid with another card is another payment.
      bakeryRowId = (
        await paste('USD 300.00 debited from A/c XX0004 on 27-11-26 at Example Bakery').expect(201)
      ).body.created[0].transactionId;

      const qif = [
        '!Type:Bank',
        ...['D11/28/2026', 'T-1250.00', 'PEXAMPLE CAFE 27/11', '^'],
        ...['D11/28/2026', 'T-300.00', 'PEXAMPLE BAKERY 27/11', '^'],
        ...['D11/25/2026', 'T-19.99', 'PEXAMPLE BOOKS', '^'],
      ].join('\n');
      await fs.promises.writeFile(qifPath, qif, 'utf-8');
      const statement = await dataSource.getRepository(Statement).save({
        userId: owner.userId,
        workspaceId: owner.workspaceId,
        walletId: dollarCard,
        fileName: 'card.qif',
        filePath: qifPath,
        fileType: FileType.QIF,
        fileSize: qif.length,
        fileHash: `sms-e2e-${randomUUID()}`,
        bankName: BankName.OTHER,
        status: StatementStatus.UPLOADED,
        currency: 'USD',
      });
      await processing.processStatement(statement.id);
      statementRows = await dataSource
        .getRepository(Transaction)
        .findBy({ statementId: statement.id, workspaceId: owner.workspaceId });
    }, 60_000);

    const statementRow = (amount: number) =>
      statementRows.find(row => Number(row.debit) === amount) as Transaction;

    it("makes the message's row the copy of the statement row imported after it", async () => {
      expect(statementRow(1250).isDuplicate).toBe(false);
      expect(await rowOf(cafeRowId)).toMatchObject({
        isDuplicate: true,
        duplicateOfId: statementRow(1250).id,
      });
      expect(statementRow(300).isDuplicate).toBe(false);
      expect((await rowOf(bakeryRowId)).isDuplicate).toBe(false);
    });

    it('books a message pasted after its statement row as that row\'s copy', async () => {
      const res = await paste(
        'USD 19.99 debited from A/c XX0003 on 24-11-26 at Example Books',
      ).expect(201);
      expect(res.body.created[0].repeatsBankRow).toBe(true);
      expect(await rowOf(res.body.created[0].transactionId)).toMatchObject({
        isDuplicate: true,
        duplicateOfId: statementRow(19.99).id,
      });
    });

    it("leaves the messages out of the account's statement coverage", async () => {
      const coverage = await as(
        request(server()).get(`/wallets/${dollarCard}/statement-coverage`),
      ).expect(200);
      expect(JSON.stringify(coverage.body)).toContain('card.qif');
      expect(JSON.stringify(coverage.body)).not.toContain('sms-');
    });

    it('keeps the payment counted when the message document goes to the trash', async () => {
      const cafeStatement = (await rowOf(cafeRowId)).statementId as string;
      await as(request(server()).delete(`/statements/${cafeStatement}`)).expect(204);
      expect((await rowOf(statementRow(1250).id)).isDuplicate).toBe(false);
      // Booked again and restored, it would count twice: the trashed one still counts as booked.
      const again = await paste('USD 1,250.00 debited from A/c XX0003 on 27-11-26 at Example Cafe');
      expect(again.body.skipped).toEqual([
        { index: 0, reason: 'duplicate', transactionId: cafeRowId },
      ]);
    });
  });

  it('refuses to read a message document again as a file', async () => {
    const res = await paste('USD 21.00 debited from A/c XX0011 on 26-11-26 at Example Diner').expect(
      201,
    );
    await as(request(server()).post(`/statements/${res.body.created[0].statementId}/reprocess`))
      .send({})
      .expect(400);
    const row = await rowOf(res.body.created[0].transactionId);
    expect(row).toMatchObject({ transactionType: 'expense', counterpartyName: 'Example Diner' });
  });

  it('counts a message that prints no date once per day it came', async () => {
    const sms = app.get(SmsTransactionService);
    const user = await dataSource.getRepository(User).findOneByOrFail({ id: owner.userId });
    const text = 'USD 4.50 debited from A/c XX0011 at Example Kiosk';
    const on = (day: string) =>
      sms.create({ user, workspaceId: owner.workspaceId, text, channel: 'paste', received: new Date(day) });
    expect((await on('2026-11-20T09:00:00Z')).created).toHaveLength(1);
    expect((await on('2026-11-20T18:00:00Z')).skipped[0].reason).toBe('duplicate');
    expect((await on('2026-11-27T09:00:00Z')).created).toHaveLength(1);
  });

  it("books a message that prints no date on the sender's own day", async () => {
    const today = new Date();
    const yesterday = new Date(today.getTime() - 86_400_000).toISOString().slice(0, 10);
    const res = await paste('USD 7.00 debited from A/c XX0011 at Example Stall', {
      receivedOn: yesterday,
    }).expect(201);
    expect(res.body.created[0].date).toBe(yesterday);
    // An impossible date is refused; a day far from today is a wrong clock and gives way.
    await paste('USD 7.01 debited from A/c XX0011 at Example Stall', { receivedOn: '2026-13-01' }).expect(400);
    await paste('USD 7.02 debited from A/c XX0011 at Example Stall', { receivedOn: '2026-02-31' }).expect(400);
    const far = await paste('USD 7.03 debited from A/c XX0011 at Example Stall', {
      receivedOn: '1999-01-01',
    }).expect(201);
    expect(far.body.created[0].date).toBe(today.toISOString().slice(0, 10));
  });

  it('skips a payment that failed', async () => {
    const res = await paste('Your payment of Rs 900.00 to ACME Store has failed. No money was debited.');
    expect(res.body.skipped).toEqual([{ index: 0, reason: 'failed' }]);
  });
});
