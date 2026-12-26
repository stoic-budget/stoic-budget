import { randomUUID } from 'node:crypto';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { countedSql } from '../../src/common/utils/counted-transactions.util';
import { ApiKeysService } from '../../src/modules/api-keys/api-keys.service';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * "Choose columns": the import wizard takes the place of a CSV statement that
 * could not be read. One document is left, and nothing is lost on the way.
 */
describe('Import in place of an unreadable statement (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = {
    owner: `replace-owner-${stamp}@example.com`,
    member: `replace-member-${stamp}@example.com`,
    other: `replace-other-${stamp}@example.com`,
  };
  let owner: E2eAccount;
  let member: E2eAccount;
  let other: E2eAccount;

  const headers = ['When', 'Who', 'Sum'];
  const mapping = { date: 0, merchant: 1, amount: 2 };
  const COFFEE = ['2026-03-02', 'Corner Cafe', '-4.50'];
  const BUDS = ['2026-03-03', 'ACME Store - Wireless Buds', '-19.99'];

  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();
  const runImport = (
    rows: string[][],
    replacesStatementId?: string,
    {
      dryRun = false,
      account = owner,
      confirmFewerRows,
    }: { dryRun?: boolean; account?: E2eAccount; confirmFewerRows?: number } = {},
  ) =>
    as(account, request(server()).post('/entity-imports')).send({
      target: 'transactions',
      mapping,
      rows,
      headers,
      fileName: 'export.csv',
      dryRun,
      options: { currency: 'USD', categorize: false, replacesStatementId, confirmFewerRows },
    });

  /** A statement as a reading that lost rows leaves it: the rows it did read, held for review. */
  const unreadStatement = async (rows: string[][], fileType = 'csv', status = 'needs_review') => {
    const id = rows.length
      ? (await runImport(rows).expect(201)).body.createdIds[0]
      : randomUUID();
    if (!rows.length) {
      await dataSource.query(
        `INSERT INTO statements (id, user_id, workspace_id, file_name, file_path, file_type, file_size, file_hash, bank_name, status, currency)
         VALUES ($1, $2, $3, 'broken.csv', '/tmp/none', 'csv', 1, $4, 'other', 'error', 'USD')`,
        [id, owner.userId, owner.workspaceId, id],
      );
    }
    await dataSource.query('UPDATE statements SET status = $2, file_type = $3 WHERE id = $1', [
      id,
      status,
      fileType,
    ]);
    return id as string;
  };

  const live = async () =>
    dataSource.query(
      `SELECT s.id, count(t.id)::int AS rows FROM statements s
         LEFT JOIN transactions t ON t.statement_id = s.id
        WHERE s.workspace_id = $1 AND s.deleted_at IS NULL
        GROUP BY s.id`,
      [owner.workspaceId],
    );

  const check = (id: string, account = owner) =>
    as(account, request(server()).get(`/entity-imports/replaceable/${id}`));

  /** The rows that count in totals, as `statement:payee`. */
  const counted = async () =>
    (
      (await dataSource.query(
        `SELECT t.statement_id || ':' || t.counterparty_name AS row FROM transactions t
          WHERE t.workspace_id = $1 AND ${countedSql('t')}`,
        [owner.workspaceId],
      )) as Array<{ row: string }>
    )
      .map(found => found.row)
      .sort();

  const approve = (statementId: string) =>
    dataSource.query('UPDATE transactions SET is_verified = true WHERE statement_id = $1', [
      statementId,
    ]);

  const restore = (id: string) =>
    as(owner, request(server()).post(`/statements/${id}/restore`)).expect(201);

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);

    owner = await registerAccount(app, emails.owner, 'Member One');
    member = await registerAccount(app, emails.member, 'Member Two');
    other = await registerAccount(app, emails.other, 'Member Three');
    const invite = await as(
      owner,
      request(server()).post(`/workspaces/${owner.workspaceId}/invitations`),
    )
      .send({ email: member.email, role: 'member' })
      .expect(201);
    await request(server())
      .post(`/workspaces/invitations/${invite.body.invitation.token}/accept`)
      .set('Authorization', `Bearer ${member.token}`)
      .expect(200);
  });

  beforeEach(async () => {
    await dataSource.query('DELETE FROM subscriptions WHERE workspace_id = $1', [owner.workspaceId]);
    await dataSource.query('DELETE FROM transactions WHERE workspace_id = $1', [owner.workspaceId]);
    await dataSource.query('DELETE FROM statements WHERE workspace_id = $1', [owner.workspaceId]);
  });

  afterAll(async () => {
    if (dataSource) {
      for (const email of Object.values(emails)) {
        await deleteUserByEmail(dataSource, email);
      }
    }
    await app.close();
  });

  it('leaves one statement with every row, the already-read one included, and undoes it', async () => {
    const old = await unreadStatement([COFFEE]);

    const preview = await runImport([COFFEE, BUDS], old, { dryRun: true }).expect(201);
    expect(preview.body.counts).toMatchObject({ created: 2, skipped: 0 });
    expect(await live()).toEqual([{ id: old, rows: 1 }]);

    const res = await runImport([COFFEE, BUDS], old).expect(201);
    expect(res.body.counts).toMatchObject({ created: 2, skipped: 0 });
    expect(await live()).toEqual([{ id: res.body.createdIds[0], rows: 2 }]);

    await as(owner, request(server()).delete(`/entity-imports/${res.body.batchId}`)).expect(200);
    expect(await live()).toEqual([{ id: old, rows: 1 }]);
  });

  it('keeps the old statement when the import creates nothing', async () => {
    const old = await unreadStatement([]);

    await runImport([['not a date', 'Corner Cafe', 'x']], old).expect(400);
    expect(await live()).toEqual([{ id: old, rows: 0 }]);
  });

  it('refuses a statement that read fine, a PDF, and one of another workspace', async () => {
    const done = await unreadStatement([COFFEE], 'csv', 'completed');
    await runImport([BUDS], done).expect(404);
    const pdf = await unreadStatement([], 'pdf', 'error');
    await runImport([BUDS], pdf).expect(404);
    const csv = await unreadStatement([]);
    await as(other, request(server()).post('/entity-imports'))
      .set('x-workspace-id', other.workspaceId)
      .send({
        target: 'transactions',
        mapping,
        rows: [BUDS],
        options: { currency: 'USD', replacesStatementId: csv },
      })
      .expect(404);
    expect((await live()).map((row: { id: string }) => row.id).sort()).toEqual(
      [done, pdf, csv].sort(),
    );
  });

  it('does not let a member replace a document somebody else uploaded', async () => {
    const old = await unreadStatement([]);

    await runImport([BUDS], old, { account: member }).expect(403);
    expect(await live()).toEqual([{ id: old, rows: 0 }]);
  });

  /**
   * After a refused replacement: the repayment still pays back `expense`, under the
   * category the link gave it.
   */
  const keepsItsLink = async (repayment: string, expense: string) => {
    const linked = async () =>
      dataSource.query(
        'SELECT category_id, reimbursement_of_id FROM transactions WHERE id = $1',
        [repayment],
      );
    const [before] = await linked();
    expect(before.reimbursement_of_id).toBe(expense);
    return async () => expect(await linked()).toEqual([before]);
  };

  const worked: Array<[string, (rowId: string) => Promise<unknown>]> = [
    [
      'is private',
      id => dataSource.query('UPDATE transactions SET is_private = true WHERE id = $1', [id]),
    ],
    [
      'is private to another member',
      id =>
        dataSource.query(
          `UPDATE transactions SET is_private = true, owner_member_id =
             (SELECT id FROM workspace_members WHERE workspace_id = $2 AND user_id = $3)
            WHERE id = $1`,
          [id, owner.workspaceId, member.userId],
        ),
    ],
    [
      'was confirmed',
      id => dataSource.query('UPDATE transactions SET is_verified = true WHERE id = $1', [id]),
    ],
    [
      'was edited by hand',
      id =>
        as(owner, request(server()).put(`/transactions/${id}`))
          .send({ paymentPurpose: 'Morning coffee' })
          .expect(200),
    ],
    [
      'is owed to someone',
      id =>
        as(owner, request(server()).put(`/owed-to-me/transactions/${id}`))
          .send({ person: 'Member Two', amount: 2 })
          .expect(200),
    ],
    [
      'pays a subscription',
      async id => {
        const sub = await as(owner, request(server()).post('/subscriptions'))
          .send({ vendorName: 'Corner Cafe', amount: 4.5, frequency: 'monthly', currency: 'USD' })
          .expect(201);
        await as(owner, request(server()).post(`/subscriptions/${sub.body.id}/charges`))
          .send({ transactionId: id })
          .expect(201);
      },
    ],
    [
      'was added by hand',
      async id => {
        const [{ statement_id }] = await dataSource.query(
          'SELECT statement_id FROM transactions WHERE id = $1',
          [id],
        );
        await as(owner, request(server()).post(`/statements/${statement_id}/rows`))
          .send({ transactionDate: '2026-03-09', counterpartyName: 'Typed By Hand', amount: -7 })
          .expect(200);
        await dataSource.query(
          `UPDATE statements SET status = 'needs_review' WHERE id = $1`,
          [statement_id],
        );
      },
    ],
    ...(['loan_interest_of_id', 'transfer_fee_of_id'] as const).map(
      (column): [string, (rowId: string) => Promise<unknown>] => [
        `is the parent of a row pointing at it by ${column}`,
        async id => {
          const other = (await runImport([BUDS]).expect(201)).body.createdIds[0];
          await dataSource.query(`UPDATE transactions SET ${column} = $1 WHERE statement_id = $2`, [
            id,
            other,
          ]);
          await dataSource.query('UPDATE statements SET deleted_at = now() WHERE id = $1', [other]);
        },
      ],
    ),
    // A replacement never takes a repayment's expense or a repayment away: either
    // would leave the repayment under the expense's category (#1971). Partial (2.00
    // of 4.50), so no transfer pair forms and the link itself is what refuses.
    [
      'is the expense a repayment pays back',
      async id => {
        const other = (await runImport([['2026-03-07', 'Member One', '-2.00']]).expect(201)).body
          .createdIds[0];
        const [{ id: repayment }] = await dataSource.query(
          'SELECT id FROM transactions WHERE statement_id = $1',
          [other],
        );
        await dataSource.query(
          `UPDATE transactions SET transaction_type = 'income', credit = 2, debit = NULL
            WHERE id = $1`,
          [repayment],
        );
        await as(owner, request(server()).post(`/transactions/${repayment}/link-reimbursement`))
          .send({ expenseId: id })
          .expect(200);
        return keepsItsLink(repayment, id);
      },
    ],
    [
      'is a repayment of an expense',
      async id => {
        const other = (await runImport([['2026-03-08', 'ACME Store', '-9.00']]).expect(201)).body
          .createdIds[0];
        const [{ id: expense }] = await dataSource.query(
          'SELECT id FROM transactions WHERE statement_id = $1',
          [other],
        );
        await dataSource.query(
          `UPDATE transactions SET transaction_type = 'income', credit = 4.5, debit = NULL
            WHERE id = $1`,
          [id],
        );
        await as(owner, request(server()).post(`/transactions/${id}/link-reimbursement`))
          .send({ expenseId: expense })
          .expect(200);
        return keepsItsLink(id, expense);
      },
    ],
    [
      'got a private tag in bulk',
      async id => {
        const tag = await as(owner, request(server()).post('/tags'))
          .send({ name: `Habit ${stamp}`, isPrivate: true })
          .expect(201);
        await as(owner, request(server()).post('/transactions/bulk-annotate'))
          .send({ ids: [id], addTagIds: [tag.body.id] })
          .expect(200);
      },
    ],
    [
      'got a private tag one row at a time',
      async id => {
        const tag = await as(owner, request(server()).post('/tags'))
          .send({ name: `Solo ${stamp}`, isPrivate: true })
          .expect(201);
        await as(owner, request(server()).put(`/transactions/${id}/tags`))
          .send({ tagIds: [tag.body.id] })
          .expect(200);
      },
    ],
    [
      'was merged by hand as a duplicate',
      async id => {
        const [{ id: first }] = await dataSource.query(
          `SELECT id FROM transactions WHERE statement_id = $1`,
          [(await runImport([['2026-03-05', 'Merge Target', '-3.00']]).expect(201)).body.createdIds[0]],
        );
        await as(owner, request(server()).post('/transactions/duplicates/merge'))
          .send({ transactionIds: [first, id] })
          .expect(200);
      },
    ],
    [
      'was kept as the original of a row merged by hand',
      async id => {
        const [{ id: second }] = await dataSource.query(
          `SELECT id FROM transactions WHERE statement_id = $1`,
          [(await runImport([['2026-03-06', 'Merge Source', '-3.50']]).expect(201)).body.createdIds[0]],
        );
        await as(owner, request(server()).post('/transactions/duplicates/merge'))
          .send({ transactionIds: [id, second] })
          .expect(200);
      },
    ],
    [
      'carries a comment thread',
      id =>
        dataSource.query(
          `INSERT INTO notes (workspace_id, user_id, transaction_id, body)
           VALUES ($1, $2, $3, 'Ask about this')`,
          [owner.workspaceId, owner.userId, id],
        ),
    ],
  ];

  it.each(worked)('refuses, before and at the import, when a row %s', async (_name, work) => {
    const old = await unreadStatement([COFFEE]);
    const [{ id }] = await dataSource.query('SELECT id FROM transactions WHERE statement_id = $1', [
      old,
    ]);
    await check(old).expect(200, { rows: 1 });
    const after = await work(id);
    const held = (await live()).find((row: { id: string }) => row.id === old);

    for (const refusal of [
      await check(old).expect(400),
      await runImport([COFFEE, BUDS], old, { dryRun: true }).expect(400),
      await runImport([COFFEE, BUDS], old).expect(400),
    ]) {
      expect(refusal.body.error.code).toBe('STATEMENT_REPLACE_REFUSED');
    }
    expect(await live()).toContainEqual(held);
    if (typeof after === 'function') {
      await after();
    }
  });

  it('does not count a subscription link the app made by itself', async () => {
    const old = await unreadStatement([COFFEE]);
    const sub = await as(owner, request(server()).post('/subscriptions'))
      .send({ vendorName: COFFEE[1], amount: 4.5, frequency: 'monthly', currency: 'USD' })
      .expect(201);
    // As the payee rule writes it on insert: a charge, with no act of a person behind it.
    await dataSource.query(
      `INSERT INTO subscription_charges (workspace_id, subscription_id, transaction_id, amount,
         currency, charge_date, expected_amount, match_status)
       SELECT workspace_id, $2, id, amount, currency, transaction_date, amount, 'matched'
         FROM transactions WHERE statement_id = $1`,
      [old, sub.body.id],
    );

    await check(old).expect(200, { rows: 1 });
  });

  it('leaves no payment of the replaced rows in a subscription', async () => {
    const old = await unreadStatement([COFFEE]);
    const sub = await as(owner, request(server()).post('/subscriptions'))
      .send({ vendorName: COFFEE[1], amount: 4.5, frequency: 'monthly', currency: 'USD' })
      .expect(201);
    await dataSource.query(
      `INSERT INTO subscription_charges (workspace_id, subscription_id, transaction_id, amount,
         currency, charge_date, expected_amount, match_status)
       SELECT workspace_id, $2, id, amount, currency, transaction_date, amount, 'matched'
         FROM transactions WHERE statement_id = $1`,
      [old, sub.body.id],
    );

    await runImport([COFFEE, BUDS], old).expect(201);

    const left = await dataSource.query(
      `SELECT c.id FROM subscription_charges c JOIN transactions t ON t.id = c.transaction_id
        WHERE c.subscription_id = $1 AND t.statement_id = $2`,
      [sub.body.id, old],
    );
    expect(left).toEqual([]);
    const march = await dataSource.query(
      `SELECT count(*)::int AS n FROM subscription_charges
        WHERE subscription_id = $1 AND charge_date = $2`,
      [sub.body.id, COFFEE[0]],
    );
    expect(march[0].n).toBeLessThanOrEqual(1);
  });

  it('checks the count again against what was written', async () => {
    const old = await unreadStatement([COFFEE, ['2026-03-04', 'Corner Bakery', '-6.00']]);
    // The twin of BUDS is in the trash while the import counts, and out of it by the time it writes.
    const twin = (await runImport([BUDS]).expect(201)).body.createdIds[0];
    await dataSource.query('UPDATE statements SET deleted_at = now() WHERE id = $1', [twin]);
    await dataSource.query(`
      CREATE FUNCTION zz_revive_twin() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        UPDATE statements SET deleted_at = NULL WHERE id = '${twin}';
        RETURN NEW;
      END $$`);
    await dataSource.query(`
      CREATE TRIGGER zz_revive_twin AFTER UPDATE OF deleted_at ON statements
      FOR EACH ROW WHEN (NEW.id = '${old}' AND NEW.deleted_at IS NOT NULL)
      EXECUTE FUNCTION zz_revive_twin()`);
    try {
      const res = await runImport([COFFEE, BUDS], old).expect(400);
      expect(res.body.error.code).toBe('STATEMENT_REPLACE_FEWER_ROWS');
    } finally {
      await dataSource.query('DROP TRIGGER zz_revive_twin ON statements');
      await dataSource.query('DROP FUNCTION zz_revive_twin()');
    }
    expect(await live()).toContainEqual({ id: old, rows: 2 });
  });

  it('puts the payments of the old rows back when the replacement is undone', async () => {
    const old = await unreadStatement([COFFEE]);
    const sub = await as(owner, request(server()).post('/subscriptions'))
      .send({ vendorName: COFFEE[1], amount: 4.5, frequency: 'monthly', currency: 'USD' })
      .expect(201);
    await dataSource.query(
      `INSERT INTO subscription_charges (workspace_id, subscription_id, transaction_id, amount,
         currency, charge_date, expected_amount, match_status)
       SELECT workspace_id, $2, id, amount, currency, transaction_date, amount, 'matched'
         FROM transactions WHERE statement_id = $1`,
      [old, sub.body.id],
    );
    const res = await runImport([BUDS], old).expect(201);

    await as(owner, request(server()).delete(`/entity-imports/${res.body.batchId}`)).expect(200);

    const back = await dataSource.query(
      `SELECT c.charge_date::text AS day FROM subscription_charges c
         JOIN transactions t ON t.id = c.transaction_id
        WHERE c.subscription_id = $1 AND t.statement_id = $2`,
      [sub.body.id, old],
    );
    expect(back).toEqual([{ day: COFFEE[0] }]);
  });

  describe('undoing a replacement of a row that paid a subscription', () => {
    const payingStatement = async () => {
      const old = await unreadStatement([COFFEE]);
      const sub = await as(owner, request(server()).post('/subscriptions'))
        .send({ vendorName: COFFEE[1], amount: 4.5, frequency: 'monthly', currency: 'USD' })
        .expect(201);
      await dataSource.query(
        `INSERT INTO subscription_charges (workspace_id, subscription_id, transaction_id, amount,
           currency, charge_date, expected_amount, match_status)
         SELECT workspace_id, $2, id, amount, currency, transaction_date, amount, 'matched'
           FROM transactions WHERE statement_id = $1`,
        [old, sub.body.id],
      );
      const res = await runImport([BUDS], old).expect(201);
      return { old, sub: sub.body.id as string, batchId: res.body.batchId as string };
    };
    const chargesOf = (old: string) =>
      dataSource.query(
        `SELECT c.id FROM subscription_charges c JOIN transactions t ON t.id = c.transaction_id
          WHERE t.statement_id = $1`,
        [old],
      );

    it('still puts the payments back when the old statement was taken out of the trash first', async () => {
      const { old, batchId } = await payingStatement();
      await restore(old);

      await as(owner, request(server()).delete(`/entity-imports/${batchId}`)).expect(200);

      expect(await chargesOf(old)).toHaveLength(1);
    });

    it('skips a payment whose subscription is gone', async () => {
      const { old, sub, batchId } = await payingStatement();
      await as(owner, request(server()).delete(`/subscriptions/${sub}`)).expect(200);

      await as(owner, request(server()).delete(`/entity-imports/${batchId}`)).expect(200);

      expect(await chargesOf(old)).toEqual([]);
    });
  });

  it('refuses a replacement whose rows another statement already holds, even when asked for none', async () => {
    await runImport([COFFEE]).expect(201);
    const old = await unreadStatement([BUDS]);

    const res = await runImport([COFFEE], old, { confirmFewerRows: 0 }).expect(400);
    expect(res.body.error.code).toBe('IMPORT_NO_VALID_ROWS');
    expect((await live()).map((row: { id: string }) => row.id)).toContain(old);
  });

  it('does not count a habit the app put on a payee it remembers', async () => {
    const old = await unreadStatement([COFFEE]);
    // The payee is matched after the import commits.
    for (let wait = 0; wait < 50; wait++) {
      const [{ n }] = await dataSource.query(
        'SELECT count(*)::int AS n FROM transactions WHERE statement_id = $1 AND payee_id IS NOT NULL',
        [old],
      );
      if (n > 0) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    const tag = await as(owner, request(server()).post('/tags'))
      .send({ name: `Remembered ${stamp}`, isPrivate: true })
      .expect(201);
    await dataSource.query(`UPDATE tags SET kind = 'habit' WHERE id = $1`, [tag.body.id]);
    await dataSource.query(
      `INSERT INTO habit_payees (workspace_id, tag_id, payee_id)
       SELECT workspace_id, $2, payee_id FROM transactions
        WHERE statement_id = $1 AND payee_id IS NOT NULL`,
      [old, tag.body.id],
    );
    await dataSource.query(
      `INSERT INTO transaction_tags (transaction_id, tag_id)
       SELECT id, $2 FROM transactions WHERE statement_id = $1`,
      [old, tag.body.id],
    );

    await check(old).expect(200, { rows: 1 });
  });

  it('refuses when a row of the statement was deleted by hand', async () => {
    const old = await unreadStatement([COFFEE, BUDS]);
    const [{ id }] = await dataSource.query(
      'SELECT id FROM transactions WHERE statement_id = $1 LIMIT 1',
      [old],
    );
    await as(owner, request(server()).delete(`/transactions/${id}`)).expect(204);

    const res = await check(old).expect(400);
    expect(res.body.error.code).toBe('STATEMENT_REPLACE_REFUSED');
  });

  it('refuses rows on a filed tax return', async () => {
    const old = await unreadStatement([COFFEE]);
    await dataSource.query(
      `UPDATE transactions SET tax_locked = true, tax_amount = 0 WHERE statement_id = $1`,
      [old],
    );

    await check(old).expect(409);
    await runImport([COFFEE, BUDS], old).expect(409);
    expect(await live()).toEqual([{ id: old, rows: 1 }]);
  });

  it('takes fewer rows than the old statement only with the count the person saw', async () => {
    const old = await unreadStatement([COFFEE, BUDS]);

    for (const confirmFewerRows of [undefined, 2]) {
      const res = await runImport([COFFEE], old, { confirmFewerRows }).expect(400);
      expect(res.body.error.code).toBe('STATEMENT_REPLACE_FEWER_ROWS');
      expect(await live()).toEqual([{ id: old, rows: 2 }]);
    }
    const res = await runImport([COFFEE], old, { confirmFewerRows: 1 }).expect(201);
    expect(await live()).toEqual([{ id: res.body.createdIds[0], rows: 1 }]);
  });

  it('keeps rows that repeat another statement from counting twice', async () => {
    const first = (await runImport([COFFEE]).expect(201)).body.createdIds[0];
    // As an upload stores it: its own fingerprint, which an import's does not match.
    await dataSource.query(
      `UPDATE transactions SET fingerprint = 'upload-' || id, is_verified = true
        WHERE statement_id = $1`,
      [first],
    );
    const old = await unreadStatement([]);

    const res = await runImport([COFFEE, BUDS], old).expect(201);
    await approve(res.body.createdIds[0]);
    expect(await counted()).toEqual(
      [`${first}:${COFFEE[1]}`, `${res.body.createdIds[0]}:${BUDS[1]}`].sort(),
    );
  });

  it('lets only who may replace a statement undo its replacement', async () => {
    await dataSource.query(
      `UPDATE workspace_members SET permissions = '{"canEditStatements":true}'
        WHERE workspace_id = $1 AND user_id = $2`,
      [owner.workspaceId, member.userId],
    );
    const old = await unreadStatement([COFFEE]);
    // May edit statements, but not one somebody else uploaded.
    await runImport([COFFEE, BUDS], old, { account: member }).expect(403);

    const res = await runImport([COFFEE, BUDS], old).expect(201);
    await as(member, request(server()).delete(`/entity-imports/${res.body.batchId}`)).expect(403);
    expect(await live()).toEqual([{ id: res.body.createdIds[0], rows: 2 }]);
  });

  /** The old reading took a card number for the payee, so no row matches the new one. */
  const MISREAD = [['2026-03-02', 'Card 4411', '-4.50']];

  it.each([
    ['the same rows', [COFFEE]],
    ['misread rows', MISREAD],
  ])('restored from the trash beside its replacement, holding %s, counts nothing twice', async (_name, oldRows) => {
    const old = await unreadStatement(oldRows);
    const res = await runImport([COFFEE, BUDS], old, { confirmFewerRows: 2 }).expect(201);
    const next = res.body.createdIds[0];

    await restore(old);
    expect(await counted()).toEqual([]);
    await approve(next);
    const after = await counted();
    expect(after).toContain(`${next}:${BUDS[1]}`);
    expect(after.filter(row => row.startsWith(old))).toEqual([]);
    expect(after.length).toBeLessThanOrEqual(2);
  });

  it('restored after the new rows were confirmed, keeps them beside misread ones', async () => {
    const old = await unreadStatement(MISREAD);
    const res = await runImport([COFFEE, BUDS], old).expect(201);
    const next = res.body.createdIds[0];
    await approve(next);

    await restore(old);
    expect(await counted()).toEqual([`${next}:${BUDS[1]}`, `${next}:${COFFEE[1]}`].sort());
  });

  // As any statement back from the trash: the earlier row takes its place and
  // waits in Review again, the later copy stands aside. Never both.
  it('restored after the new rows were confirmed, hands a payment both hold back to Review', async () => {
    const old = await unreadStatement([COFFEE]);
    const res = await runImport([COFFEE, BUDS], old).expect(201);
    const next = res.body.createdIds[0];
    await approve(next);

    await restore(old);
    expect(await counted()).toEqual([`${next}:${BUDS[1]}`]);
    await approve(old);
    expect(await counted()).toEqual([`${next}:${BUDS[1]}`, `${old}:${COFFEE[1]}`].sort());
  });

  it('refuses the undo once the old statement is deleted for good', async () => {
    const old = await unreadStatement([COFFEE]);
    const res = await runImport([COFFEE, BUDS], old).expect(201);
    await as(owner, request(server()).delete(`/statements/${old}?permanent=true`)).expect(204);

    await as(owner, request(server()).delete(`/entity-imports/${res.body.batchId}`)).expect(404);
    expect(await live()).toEqual([{ id: res.body.createdIds[0], rows: 2 }]);
  });

  it('does not take a replacement from an API key', async () => {
    const old = await unreadStatement([]);
    const { key } = await app
      .get(ApiKeysService)
      .generate(owner.workspaceId, owner.userId, 'Import key', {
        scopes: ['transaction.view', 'transaction.create'],
      });

    await request(server())
      .post('/entity-imports')
      .set('x-api-key', key)
      .send({
        target: 'transactions',
        mapping,
        rows: [BUDS],
        options: { currency: 'USD', replacesStatementId: old },
      })
      .expect(403);
    expect(await live()).toEqual([{ id: old, rows: 0 }]);
  });

  it('does not answer the replaceable check to an API key', async () => {
    const old = await unreadStatement([]);
    const { key } = await app.get(ApiKeysService).generate(owner.workspaceId, owner.userId, 'Check key');

    await request(server()).get(`/entity-imports/replaceable/${old}`).set('x-api-key', key).expect(403);
  });
});
