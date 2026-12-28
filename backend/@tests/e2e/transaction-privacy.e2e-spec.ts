import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { Transaction, TransactionType } from '../../src/entities/transaction.entity';
import { SCOPE_PRESETS } from '../../src/modules/api-keys/api-key-scopes';
import { ApiKeysService } from '../../src/modules/api-keys/api-keys.service';
import { SubscriptionDetectionService } from '../../src/modules/subscriptions/subscription-detection.service';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

interface ListedTransaction {
  id: string;
  counterpartyName: string;
  paymentPurpose: string;
  amount: number;
  isPrivate: boolean;
  categoryId: string | null;
  privateCategoryId: string | null;
}

/**
 * A private transaction hides what it was, never that it happened.
 *
 * The invariant the whole feature rests on: what a person is shown must add up
 * to what they can see. If a total counted a row that its list refused to show,
 * the difference between the two would be the hidden amount — privacy anyone
 * could undo with a subtraction. So the money stays visible to the household
 * and only the merchant, the purpose and the category go away.
 */
describe('Private transactions (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails = {
    owner: `priv-owner-${stamp}@example.com`,
    partner: `priv-partner-${stamp}@example.com`,
  };
  let owner: E2eAccount;
  let partner: E2eAccount;
  let ownerMemberId: string;
  let partnerMemberId: string;
  let giftsCategoryId: string;
  const ids: Record<string, string> = {};

  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', owner.workspaceId);
  const server = () => app.getHttpServer();

  async function bookExpense(merchant: string, amount: string): Promise<string> {
    const statement = await as(owner, request(server()).post('/statements/manual-expense'))
      .field('amount', amount)
      .field('currency', 'EUR')
      .field('merchant', merchant)
      .field('categoryId', giftsCategoryId)
      .field('date', '2026-12-14')
      .expect(201);
    const listed = await as(
      owner,
      request(server()).get(`/transactions?statementId=${statement.body.id}`),
    ).expect(200);
    return listed.body.data[0].id;
  }

  async function membershipId(userId: string): Promise<string> {
    const [row] = await dataSource.query(
      'SELECT id FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [owner.workspaceId, userId],
    );
    return row.id;
  }

  const listFor = async (account: E2eAccount): Promise<ListedTransaction[]> => {
    const res = await as(account, request(server()).get('/transactions')).expect(200);
    return res.body.data;
  };

  const categoryTotals = async (
    account: E2eAccount,
  ): Promise<Array<{ name: string; amount: number }>> => {
    const res = await as(
      account,
      request(server()).get('/reports/top-categories?dateFrom=2026-01-01&dateTo=2026-12-31'),
    ).expect(200);
    return res.body.categories
      .map((row: { name: string; amount: number }) => ({
        name: row.name,
        amount: Number(row.amount),
      }))
      .sort((a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name));
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);

    owner = await registerAccount(app, emails.owner, 'Privacy Owner');

    // The rows are booked in EUR: the reports, in the workspace's currency, count them as booked.

    await dataSource.query("UPDATE workspaces SET currency = 'EUR' WHERE id = $1", [owner.workspaceId]);
    partner = await registerAccount(app, emails.partner, 'Privacy Partner');

    const invite = await as(
      owner,
      request(server()).post(`/workspaces/${owner.workspaceId}/invitations`),
    )
      .send({ email: partner.email, role: 'member', permissions: { canEditStatements: true } })
      .expect(201);
    await request(server())
      .post(`/workspaces/invitations/${invite.body.invitation.token}/accept`)
      .set('Authorization', `Bearer ${partner.token}`)
      .expect(200);

    ownerMemberId = await membershipId(owner.userId);
    partnerMemberId = await membershipId(partner.userId);

    const categories = await as(owner, request(server()).get('/categories?type=expense')).expect(
      200,
    );
    giftsCategoryId = categories.body[0].id;

    ids.gift = await bookExpense('Jewellery shop', '70');
    ids.shared = await bookExpense('Bakery', '30');

    await as(owner, request(server()).put(`/transactions/${ids.gift}`))
      .send({ ownerMemberId })
      .expect(200);
  });

  afterAll(async () => {
    if (dataSource) {
      for (const email of Object.values(emails)) {
        await deleteUserByEmail(dataSource, email);
      }
    }
    await app.close();
  });

  describe('making a row private', () => {
    it('refuses a row that belongs to the household', () => {
      // Nobody to keep a secret from.
      return as(owner, request(server()).put(`/transactions/${ids.shared}`))
        .send({ isPrivate: true })
        .expect(400);
    });

    it('refuses a row that belongs to someone else', async () => {
      await as(owner, request(server()).put(`/transactions/${ids.shared}`))
        .send({ ownerMemberId: partnerMemberId })
        .expect(200);

      await as(owner, request(server()).put(`/transactions/${ids.shared}`))
        .send({ isPrivate: true })
        .expect(400);

      await as(owner, request(server()).put(`/transactions/${ids.shared}`))
        .send({ ownerMemberId: null })
        .expect(200);
    });

    it('moves the row into the workspace’s Private category', async () => {
      await as(owner, request(server()).put(`/transactions/${ids.gift}`))
        .send({ isPrivate: true })
        .expect(200);

      const mine = (await listFor(owner)).find(tx => tx.id === ids.gift);
      expect(mine?.isPrivate).toBe(true);
      expect(mine?.categoryId).not.toBe(giftsCategoryId);
      // The owner keeps the category it really belongs to.
      expect(mine?.privateCategoryId).toBe(giftsCategoryId);
    });
  });

  describe('what each person sees', () => {
    it('shows the owner their own row in full', async () => {
      const mine = (await listFor(owner)).find(tx => tx.id === ids.gift);
      expect(mine?.counterpartyName).toBe('Jewellery shop');
    });

    it('hides the merchant, the purpose and the real category from the partner', async () => {
      const theirs = (await listFor(partner)).find(tx => tx.id === ids.gift);
      expect(theirs?.counterpartyName).toBe('—');
      expect(theirs?.paymentPurpose).toBe('—');
      expect(theirs?.privateCategoryId).toBeNull();
    });

    it('hides the merchant on every other way to the row, not only the list', async () => {
      const [{ statement_id: statementId }] = await dataSource.query(
        'SELECT statement_id FROM transactions WHERE id = $1',
        [ids.gift],
      );
      // Storage opens a document only for someone who may read all of its rows: for the
      // partner it answers as for a document that is not there.
      const viaFile = await as(partner, request(server()).get(`/storage/files/${statementId}`)).expect(
        404,
      );
      expect(JSON.stringify(viaFile.body)).not.toMatch(/jewellery/i);
      const viaStatement = await as(partner, request(server()).get(`/statements/${statementId}`)).expect(
        200,
      );
      const row = viaStatement.body.transactions.find((tx: ListedTransaction) => tx.id === ids.gift);
      expect(row.counterpartyName).toBe('—');
      expect(row.paymentPurpose).toBe('—');
      expect(Number(row.amount)).toBe(70);
      expect(JSON.stringify(viaStatement.body)).not.toMatch(/jewellery/i);
      // The payee names the merchant as plainly: the owner's rows carry it, but not here.
      expect(row.payee ?? null).toBeNull();
      // Still the owner's to read in full.
      const own = await as(owner, request(server()).get(`/storage/files/${statementId}`)).expect(200);
      const ownRow = own.body.transactions.find((tx: ListedTransaction) => tx.id === ids.gift);
      expect(ownRow.counterpartyName).toBe('Jewellery shop');
      expect(ownRow.payee?.name).toBeTruthy();
    });

    it('keeps the row out of the partner’s search, which would match it by the hidden merchant', async () => {
      const search = (account: E2eAccount) =>
        as(account, request(server()).get('/search?q=jewellery')).expect(200);

      const theirs = await search(partner);
      // The answer echoes the query, so only the results are looked at.
      expect(JSON.stringify(theirs.body.results)).not.toMatch(/jewellery/i);
      expect(theirs.body.results.map((hit: { id: string }) => hit.id)).not.toContain(ids.gift);
      // No row of it either: a hit's day and amount would name the purchase as plainly.
      expect(theirs.body.results.filter((hit: { kind: string }) => hit.kind === 'transaction')).toEqual(
        [],
      );

      const own = await search(owner);
      const hit = own.body.results.find((result: { id: string }) => result.id === ids.gift);
      expect(hit?.title).toBe('Jewellery shop');
      expect(hit?.transaction?.amount).toBe(-70);
    });

    it('keeps the row, its date and its amount in the partner’s list', async () => {
      const theirs = (await listFor(partner)).find(tx => tx.id === ids.gift);
      expect(theirs).toBeDefined();
      expect(Number(theirs?.amount)).toBe(70);
    });
  });

  describe('the totals still add up', () => {
    it('counts the same money for both people', async () => {
      const [mine, theirs] = await Promise.all([categoryTotals(owner), categoryTotals(partner)]);
      const sum = (rows: Array<{ amount: number }>) =>
        rows.reduce((total, row) => total + row.amount, 0);

      expect(sum(mine)).toBe(100);
      expect(sum(theirs)).toBe(sum(mine));
    });

    it('files the hidden money under Private for everyone, so no category has a gap', async () => {
      // This is the subtraction that must not work: if the gift still counted
      // towards Gifts for one of them, that category would differ between the
      // two views by exactly 70.
      const [mine, theirs] = await Promise.all([categoryTotals(owner), categoryTotals(partner)]);
      expect(theirs).toEqual(mine);

      const privateBucket = theirs.find(row => row.name === 'Private');
      expect(privateBucket?.amount).toBe(70);
    });

    it('shows the partner a total that matches the rows they can see', async () => {
      const rows = await listFor(partner);
      const visible = rows.reduce((total, row) => total + Math.abs(Number(row.amount)), 0);
      const reported = (await categoryTotals(partner)).reduce(
        (total, row) => total + row.amount,
        0,
      );

      expect(visible).toBe(reported);
    });
  });

  /**
   * Everything that is not the list itself: the routes that hand a row back,
   * the aggregates keyed by merchant, the exports. None of them may name the
   * owner's private merchant to the partner; the ones that are only ever read
   * by their caller still name it to the owner.
   */
  describe('every other way to the merchant', () => {
    const named = (res: request.Response, pattern = /jewellery/i): boolean =>
      pattern.test(res.text ?? JSON.stringify(res.body ?? null));
    let statementId: string;
    let privateCategoryId: string;
    let refundId: string;

    /** Same request as the owner and as the partner, owner first so a shared cache would show. */
    const both = async (
      send: (account: E2eAccount) => request.Test,
    ): Promise<{ mine: request.Response; theirs: request.Response }> => {
      const mine = await send(owner);
      const theirs = await send(partner);
      expect(mine.status).toBeLessThan(300);
      expect(theirs.status).toBeLessThan(300);
      return { mine, theirs };
    };

    async function makePrivate(id: string): Promise<void> {
      await as(owner, request(server()).put(`/transactions/${id}`))
        .send({ ownerMemberId })
        .expect(200);
      await as(owner, request(server()).put(`/transactions/${id}`))
        .send({ isPrivate: true })
        .expect(200);
    }

    beforeAll(async () => {
      [{ statement_id: statementId, category_id: privateCategoryId }] = await dataSource.query(
        'SELECT statement_id, category_id FROM transactions WHERE id = $1',
        [ids.gift],
      );
      // Money coming back the same week: the transfer and reimbursement pickers start from it.
      refundId = await bookExpense('Refund desk', '15');
      await as(owner, request(server()).put(`/transactions/${refundId}`))
        .send({ debit: 0, credit: 15 })
        .expect(200);
    });

    it('hands the row back redacted from every transaction route', async () => {
      // A second copy of the gift, so the duplicate finder has a group to show.
      const repo = dataSource.getRepository(Transaction);
      const { id: _id, ...gift } = await repo.findOneByOrFail({ id: ids.gift });
      const copy = await repo.save(repo.create({ ...gift, createdAt: undefined }));

      const routes: Array<(account: E2eAccount) => request.Test> = [
        account => as(account, request(server()).get(`/transactions/${ids.gift}/split`)),
        account => as(account, request(server()).get('/transactions/duplicates/detect')),
        account =>
          as(account, request(server()).get(`/transactions/${refundId}/transfer-candidates`)),
      ];
      try {
        // An edit of somebody else's private row finds nothing to answer with
        // (private-row-writes.e2e-spec); the owner's comes back in full.
        await as(partner, request(server()).put(`/transactions/${ids.gift}`)).send({}).expect(404);
        for (const route of routes) {
          const { mine, theirs } = await both(route);
          expect(theirs.text).toContain(ids.gift);
          expect(named(theirs)).toBe(false);
          expect(named(mine)).toBe(true);
        }
        // What a repayment could pay back leaves another member's private expense
        // out altogether: picking it would file the money under a row they cannot read.
        const candidates = await both(account =>
          as(account, request(server()).get(`/transactions/${refundId}/reimbursement-candidates`)),
        );
        expect(candidates.mine.text).toContain(ids.gift);
        expect(named(candidates.mine)).toBe(true);
        expect(candidates.theirs.text).not.toContain(ids.gift);
        // The rule preview leaves another member's private row out altogether: even
        // a rule on the amount would otherwise say the row is there and what it cost.
        const preview = await both(account =>
          as(account, request(server()).post('/categorization-rules/test')).send({
            conditions: [{ field: 'amount', operator: 'greater_than', value: -1 }],
            transactionIds: [ids.gift],
          }),
        );
        expect(preview.mine.body.matchedTransactions).toBe(1);
        expect(named(preview.mine)).toBe(true);
        expect(preview.theirs.body.matchedTransactions).toBe(0);
        expect(preview.theirs.text).not.toContain(ids.gift);
        // The rule test cannot be turned into a yes/no question about the merchant either.
        const probe = await as(partner, request(server()).post('/categorization-rules/test'))
          .send({
            conditions: [{ field: 'counterparty_name', operator: 'contains', value: 'Jewel' }],
            transactionIds: [ids.gift],
          })
          .expect(200);
        expect(probe.body.matchedTransactions).toBe(0);
      } finally {
        await repo.delete({ id: copy.id });
      }
    });

    it('does not re-run the rules on it for the partner, who could read its comment and payee by them', async () => {
      const before = await dataSource.query(
        'SELECT category_id, comments, payee_id FROM transactions WHERE id = $1',
        [ids.gift],
      );

      const bulk = await as(partner, request(server()).post('/classification/bulk'))
        .send({ transactionIds: [ids.gift] })
        .expect(200);
      expect(bulk.body).toMatchObject({ total: 1, notFound: 1, successful: 0 });
      await as(partner, request(server()).post(`/classification/transaction/${ids.gift}`)).expect(
        404,
      );

      expect(
        await dataSource.query('SELECT category_id, comments, payee_id FROM transactions WHERE id = $1', [
          ids.gift,
        ]),
      ).toEqual(before);
    });

    it("books nothing when another member's receipt is for a purchase on a private row", async () => {
      const [{ id: receiptId }] = await dataSource.query(
        `INSERT INTO receipts
           (user_id, workspace_id, source, subject, sender, received_at, parsed_data, status)
         VALUES ($1, $2, 'upload', 'theirs.jpg', 'me', now(), $3::jsonb, 'draft')
         RETURNING id`,
        [
          partner.userId,
          owner.workspaceId,
          JSON.stringify({ amount: 70, currency: 'EUR', date: '2026-12-14', vendor: 'Shop' }),
        ],
      );
      const matches = await both(account =>
        as(account, request(server()).get(`/receipts/${receiptId}/transaction-matches`)),
      );
      expect(matches.theirs.body.suggestion).toBeNull();
      expect(matches.theirs.body.suggestionUnavailable).toBe(true);
      expect(matches.theirs.text).not.toContain(ids.gift);
      const [original] = await dataSource.query(
        'SELECT counterparty_name, transaction_date FROM transactions WHERE id = $1',
        [ids.gift],
      );
      // The row's owner is offered it as the suggestion.
      expect(matches.mine.body.suggestion.transactionIds).toEqual([ids.gift]);
      expect(matches.mine.body).not.toHaveProperty('suggestionUnavailable');
      // Only the fact is stored: no id of a row the uploader cannot read.
      const [stored] = await dataSource.query('SELECT metadata FROM receipts WHERE id = $1', [
        receiptId,
      ]);
      expect(stored.metadata).toMatchObject({
        transactionMatch: null,
        transactionMatchWithheld: true,
      });
      const count = async () =>
        (
          await dataSource.query(
            'SELECT count(*)::int AS n FROM transactions WHERE workspace_id = $1',
            [owner.workspaceId],
          )
        )[0].n;
      const before = await count();
      const refused = await as(partner, request(server()).post(`/receipts/${receiptId}/approve`))
        .send({})
        .expect(409);
      expect(refused.body.error?.code ?? refused.body.code).toBe('RECEIPT_SUGGESTION_UNAVAILABLE');
      const bulk = await as(partner, request(server()).post('/receipts/bulk-approve'))
        .send({ receiptIds: [receiptId] })
        .expect(201);
      expect(bulk.body).toMatchObject({ approved: 0, failed: 1 });
      expect(await count()).toBe(before);

      // A payee the partner cannot read changes nothing about the answer they get.
      await dataSource.query(
        "UPDATE transactions SET counterparty_name = 'Shop', transaction_date = '2026-12-11' WHERE id = $1",
        [ids.gift],
      );
      const shown = await as(partner, request(server()).get(`/receipts/${receiptId}/transaction-matches`));
      await dataSource.query("UPDATE transactions SET counterparty_name = 'Zzz' WHERE id = $1", [ids.gift]);
      const renamed = await as(partner, request(server()).get(`/receipts/${receiptId}/transaction-matches`));
      expect(shown.body.suggestionUnavailable).toBe(true);
      expect(renamed.body.suggestionUnavailable).toBe(true);
      await dataSource.query(
        'UPDATE transactions SET counterparty_name = $2, transaction_date = $3 WHERE id = $1',
        [ids.gift, original.counterparty_name, original.transaction_date],
      );

      // A scan of the same purchase: confirming its row in Review would count it twice.
      const [{ id: statementId }] = await dataSource.query(
        `INSERT INTO statements
           (user_id, workspace_id, file_name, file_path, file_type, file_size, file_hash, bank_name,
            status, currency, parsing_details)
         SELECT $1, $2, 'scan.jpg', '/tmp/scan-withheld.jpg', file_type, 1, 'withheld-scan', bank_name,
            'completed', 'EUR', '{"detectedBy":"receipt-scan"}'::jsonb
           FROM statements WHERE workspace_id = $2 LIMIT 1
         RETURNING id`,
        [partner.userId, owner.workspaceId],
      );
      const scanRow = await dataSource.getRepository(Transaction).save({
        workspaceId: owner.workspaceId,
        statementId,
        transactionDate: new Date('2026-12-14'),
        counterpartyName: 'Shop',
        paymentPurpose: 'Shop',
        currency: 'EUR',
        transactionType: TransactionType.EXPENSE,
        amount: 70,
        debit: 70,
        isVerified: false,
      });
      await dataSource.query('UPDATE receipts SET statement_id = $2 WHERE id = $1', [
        receiptId,
        statementId,
      ]);
      const confirm = (account: E2eAccount) =>
        as(account, request(server()).post('/review-inbox/transactions/approve')).send({
          ids: [scanRow.id],
        });
      const held = await confirm(partner).expect(409);
      expect(held.body.error?.code ?? held.body.code).toBe('RECEIPT_SUGGESTION_UNAVAILABLE');
      expect(held.text).not.toContain(ids.gift);
      const verified = async (id: string) =>
        (await dataSource.query('SELECT is_verified, is_duplicate FROM transactions WHERE id = $1', [id]))[0];
      expect(await verified(scanRow.id)).toMatchObject({ is_verified: false });

      // The row's owner settles it onto their own row, on the receipt page's approve too.
      await as(owner, request(server()).post(`/receipts/${receiptId}/approve`))
        .send({})
        .expect(201);
      const [settled] = await dataSource.query(
        'SELECT transaction_id, metadata FROM receipts WHERE id = $1',
        [receiptId],
      );
      expect(settled.transaction_id).toBe(ids.gift);
      expect(settled.metadata.transactionMatch).toBeNull();
      expect(await verified(scanRow.id)).toMatchObject({ is_duplicate: true });

      // And by confirming the scan's row in Review.
      await dataSource.query(
        "UPDATE receipts SET transaction_id = NULL, status = 'draft' WHERE id = $1",
        [receiptId],
      );
      await dataSource.query(
        'UPDATE transactions SET is_duplicate = false, duplicate_of_id = NULL WHERE id = $1',
        [scanRow.id],
      );
      await confirm(owner).expect(200);
      expect(await verified(scanRow.id)).toMatchObject({ is_duplicate: true });
      await dataSource.query('DELETE FROM receipts WHERE id = $1', [receiptId]);
      await dataSource.query('DELETE FROM transactions WHERE id = $1', [scanRow.id]);
      await dataSource.query('DELETE FROM statements WHERE id = $1', [statementId]);
    });

    it('holds a receipt back only for one private charge of its price, never for several adding up', async () => {
      const [gift] = await dataSource.query(
        'SELECT owner_member_id FROM transactions WHERE id = $1',
        [ids.gift],
      );
      const privateRow = (amount: number, date: string) =>
        dataSource.getRepository(Transaction).save({
          workspaceId: owner.workspaceId,
          transactionDate: new Date(date),
          counterpartyName: `Private ${amount}`,
          paymentPurpose: 'Card',
          currency: 'EUR',
          transactionType: TransactionType.EXPENSE,
          amount,
          debit: amount,
          isPrivate: true,
          ownerMemberId: gift.owner_member_id,
        });
      const receiptOf = async (amount: number) => {
        const [{ id }] = await dataSource.query(
          `INSERT INTO receipts
             (user_id, workspace_id, source, subject, sender, received_at, parsed_data, status)
           VALUES ($1, $2, 'upload', 'r.jpg', 'me', now(), $3::jsonb, 'draft')
           RETURNING id`,
          [
            partner.userId,
            owner.workspaceId,
            JSON.stringify({ amount, currency: 'EUR', date: '2027-03-10', vendor: 'Example Market' }),
          ],
        );
        await as(partner, request(server()).get(`/receipts/${id}/transaction-matches`)).expect(200);
        return id as string;
      };
      const approve = (account: E2eAccount, id: string) =>
        as(account, request(server()).post(`/receipts/${id}/approve`)).send({});
      const rows = [
        await privateRow(4.2, '2027-03-09'),
        await privateRow(60.1, '2027-03-10'),
        await privateRow(12, '2027-03-07'),
      ];

      // 4.20 + 60.10 is this receipt's price: unrelated rows, so nothing is held back.
      const summed = await receiptOf(64.3);
      const booked = await approve(partner, summed).expect(201);

      // One charge of the price, another payee, three days off: held from who cannot read it,
      // while its owner books the receipt as with any row too weak to suggest.
      const single = await receiptOf(12);
      await approve(partner, single).expect(409);
      const own = await approve(owner, single).expect(201);

      await dataSource.query('DELETE FROM receipts WHERE id = ANY($1)', [[summed, single]]);
      await dataSource.query('DELETE FROM transactions WHERE id = ANY($1)', [
        [...rows.map(row => row.id), booked.body.transaction.id, own.body.transaction.id],
      ]);
    });

    it('keeps the merchant out of the search box, the receipt picker and the documents list', async () => {
      const search = await both(account =>
        as(account, request(server()).get('/search?q=jewel')),
      );
      expect(named(search.theirs)).toBe(false);
      expect(named(search.mine)).toBe(true);

      const [{ id: receiptId }] = await dataSource.query(
        `INSERT INTO receipts
           (user_id, workspace_id, source, subject, sender, received_at, parsed_data, status)
         VALUES ($1, $2, 'scan', 'probe.jpg', 'scan', now(), $3::jsonb, 'draft')
         RETURNING id`,
        [
          owner.userId,
          owner.workspaceId,
          JSON.stringify({ amount: 70, currency: 'EUR', date: '2026-12-14', vendor: 'Shop' }),
        ],
      );
      const matches = await both(account =>
        as(account, request(server()).get(`/receipts/${receiptId}/transaction-matches`)),
      );
      // Not offered at all: an approve refuses another member's private row (#1795).
      expect(matches.theirs.text).not.toContain(ids.gift);
      expect(named(matches.theirs)).toBe(false);
      expect(named(matches.mine)).toBe(true);
      // The partner is told only that a suggestion exists that they cannot use, so the page does
      // not say nothing matched; the owner is not told that at all.
      expect(matches.theirs.body.suggestion).toBeNull();
      expect(matches.theirs.body.suggestionUnavailable).toBe(true);
      expect(matches.mine.body).not.toHaveProperty('suggestionUnavailable');
      // The suggestion stored on the receipt names the owner's row; no read gives the partner its id.
      const stored = await dataSource.query('SELECT metadata FROM receipts WHERE id = $1', [receiptId]);
      expect(stored[0].metadata.transactionMatch.transactionIds).toContain(ids.gift);
      const receiptReads = await both(account =>
        as(account, request(server()).get(`/receipts/${receiptId}`)),
      );
      expect(receiptReads.mine.text).toContain(ids.gift);
      expect(receiptReads.theirs.status).toBe(200);
      expect(receiptReads.theirs.text).not.toContain(ids.gift);
      for (const path of ['/receipts?limit=100', '/receipts/documents?limit=100']) {
        const list = await as(partner, request(server()).get(path)).expect(200);
        expect(list.text).toContain(receiptId);
        expect(list.text).not.toContain(ids.gift);
      }
      // Nor any write's answer to the partner. Upload and scan answer only the uploader, whose own
      // suggestion never names a row they cannot read (checked below); they pass the same filter.
      const writes = [
        as(partner, request(server()).patch(`/receipts/${receiptId}`)).send({
          parsedData: { vendor: 'Shop' },
        }),
        as(partner, request(server()).patch(`/receipts/${receiptId}/location`)).send({
          latitude: 52.52,
          longitude: 13.4,
        }),
        as(partner, request(server()).delete(`/receipts/${receiptId}/location`)),
      ];
      for (const write of writes) {
        const answer = await write;
        expect(answer.status).toBeLessThan(300);
        expect(answer.text).toContain(receiptId);
        expect(answer.text).not.toContain(ids.gift);
      }
      const stillStored = await dataSource.query('SELECT metadata FROM receipts WHERE id = $1', [
        receiptId,
      ]);
      expect(stillStored[0].metadata.transactionMatch.transactionIds).toContain(ids.gift);
      // An approve that names no row would use that suggestion: refused without naming the row,
      // and nothing booked, by the receipt's approve and by bulk approve alike.
      const rowCount = async () =>
        (
          await dataSource.query('SELECT count(*)::int AS n FROM transactions WHERE workspace_id = $1', [
            owner.workspaceId,
          ])
        )[0].n;
      const rowsBefore = await rowCount();
      // Even with the owner's row pending, the partner hears "unavailable", never its state.
      await dataSource.query('UPDATE transactions SET is_pending = true WHERE id = $1', [ids.gift]);
      const refused = await as(partner, request(server()).post(`/receipts/${receiptId}/approve`))
        .send({})
        .expect(409);
      await dataSource.query('UPDATE transactions SET is_pending = false WHERE id = $1', [ids.gift]);
      expect(refused.body.error?.code ?? refused.body.code).toBe('RECEIPT_SUGGESTION_UNAVAILABLE');
      expect(refused.text).not.toContain(ids.gift);
      const bulk = await as(partner, request(server()).post('/receipts/bulk-approve'))
        .send({ receiptIds: [receiptId] })
        .expect(201);
      expect(bulk.body).toMatchObject({ approved: 0, failed: 1 });
      expect(bulk.body.errors[0].error).toBe(
        "This receipt's suggested match isn't available to you. Open the receipt to pick a bank row or book it as new",
      );
      expect(bulk.text).not.toContain(ids.gift);
      expect(await rowCount()).toBe(rowsBefore);
      const approved = await as(partner, request(server()).post(`/receipts/${receiptId}/approve`))
        .send({ transactionId: null })
        .expect(201);
      expect(approved.text).toContain(receiptId);
      expect(approved.text).not.toContain(ids.gift);
      // The expense that approve booked is the partner's test residue, not the household's.
      await dataSource.query(
        "UPDATE receipts SET transaction_id = NULL, status = 'draft' WHERE id = $1",
        [receiptId],
      );
      await dataSource.query('DELETE FROM transactions WHERE id = $1', [approved.body.transaction.id]);

      // Approved onto the owner's private row: no answer to the partner names the row there either.
      await dataSource.query(
        "UPDATE receipts SET transaction_id = $2, status = 'approved' WHERE id = $1",
        [receiptId, ids.gift],
      );
      const located = await as(partner, request(server()).patch(`/receipts/${receiptId}/location`))
        .send({ latitude: 52.52, longitude: 13.4 });
      expect(located.status).toBeLessThan(300);
      expect(located.text).toContain(receiptId);
      expect(located.text).not.toContain(ids.gift);
      const again = await as(partner, request(server()).post(`/receipts/${receiptId}/approve`))
        .send({})
        .expect(400);
      expect(again.text).not.toContain(ids.gift);
      // MCP answers as its own get_receipt does: not found, without the row.
      const partnerKey = (
        await app.get(ApiKeysService).generate(owner.workspaceId, partner.userId, 'privacy', {
          scopes: SCOPE_PRESETS.write as never,
        })
      ).key;
      await as(owner, request(server()).patch(`/workspaces/${owner.workspaceId}`))
        .send({ plugins: { mcp: true } })
        .expect(200);
      const mcpApprove = (args: Record<string, unknown>) =>
        request(server())
          .post('/mcp')
          .set('x-api-key', partnerKey)
          .set('Accept', 'application/json, text/event-stream')
          .send({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name: 'approve_receipt', arguments: args },
          });
      const mcp = await mcpApprove({ id: receiptId });
      expect(mcp.body.result?.isError).toBe(true);
      expect(mcp.text).toContain('MCP_RECEIPT_NOT_FOUND');
      expect(mcp.text).not.toContain(ids.gift);
      const ownersAgain = await as(owner, request(server()).post(`/receipts/${receiptId}/approve`))
        .send({})
        .expect(201);
      expect(ownersAgain.body.receipt.transactionId).toBe(ids.gift);
      expect(await rowCount()).toBe(rowsBefore);
      await dataSource.query(
        "UPDATE receipts SET transaction_id = NULL, status = 'draft' WHERE id = $1",
        [receiptId],
      );
      // A row the partner's MCP call books is answered, even on a receipt `get_receipt` hides
      // from them (its statement holds the owner's private row): "not found" would invite
      // booking the purchase again.
      const [{ statement_id: giftStatement }] = await dataSource.query(
        'SELECT statement_id FROM transactions WHERE id = $1',
        [ids.gift],
      );
      const [{ id: onGiftStatement }] = await dataSource.query(
        `INSERT INTO receipts
           (user_id, workspace_id, source, subject, sender, received_at, parsed_data, status, statement_id)
         VALUES ($1, $2, 'upload', 'probe.jpg', 'me', now(), $3::jsonb, 'draft', $4)
         RETURNING id`,
        [
          owner.userId,
          owner.workspaceId,
          JSON.stringify({ amount: 99, currency: 'EUR', date: '2026-12-14', vendor: 'Unrelated' }),
          giftStatement,
        ],
      );
      const bookedNew = await mcpApprove({ id: onGiftStatement, transactionId: null });
      expect(bookedNew.body.result?.isError).not.toBe(true);
      expect(bookedNew.text).not.toContain(ids.gift);
      const { transactionId: newRow } = JSON.parse(bookedNew.body.result.content[0].text);
      expect(newRow).toEqual(expect.any(String));
      expect(await rowCount()).toBe(rowsBefore + 1);
      await dataSource.query('DELETE FROM receipts WHERE id = $1', [onGiftStatement]);
      await dataSource.query('DELETE FROM transactions WHERE id = $1', [newRow]);

      // A receipt the partner uploads never stores the owner's private row as its suggestion.
      const [{ id: partnersReceipt }] = await dataSource.query(
        `INSERT INTO receipts
           (user_id, workspace_id, source, subject, sender, received_at, parsed_data, status)
         VALUES ($1, $2, 'scan', 'probe.jpg', 'scan', now(), $3::jsonb, 'draft')
         RETURNING id`,
        [
          partner.userId,
          owner.workspaceId,
          JSON.stringify({ amount: 70, currency: 'EUR', date: '2026-12-14', vendor: 'Shop' }),
        ],
      );
      await as(owner, request(server()).get(`/receipts/${partnersReceipt}/transaction-matches`)).expect(200);
      const partnersStored = await dataSource.query('SELECT metadata FROM receipts WHERE id = $1', [
        partnersReceipt,
      ]);
      expect(partnersStored[0].metadata.transactionMatch?.transactionIds ?? []).not.toContain(ids.gift);

      const description = (res: request.Response) =>
        res.body.data.find((row: { id: string }) => row.id === statementId)?.transactionSummary
          ?.description;
      const statements = await both(account =>
        as(account, request(server()).get('/statements?limit=100')),
      );
      expect(description(statements.mine)).toBe('Jewellery shop');
      expect(description(statements.theirs) ?? '').not.toMatch(/jewellery/i);
    });

    it('fills a custom table and a statement export without it', async () => {
      // A table is read by the whole workspace, so not even the owner's own fill names it.
      const preview = await as(owner, request(server()).post('/custom-tables/source-preview'))
        .send({ kind: 'transactions', filters: { ids: [ids.gift] } })
        .expect(201);
      expect(preview.body.count).toBe(1);
      expect(named(preview)).toBe(false);

      // The export belongs to the document, which Storage does not open for the partner.
      const mine = await as(
        owner,
        request(server()).get(`/storage/files/${statementId}/transactions/export`),
      ).expect(200);
      expect(named(mine)).toBe(true);
      const theirs = await as(
        partner,
        request(server()).get(`/storage/files/${statementId}/transactions/export`),
      ).expect(404);
      expect(named(theirs)).toBe(false);
    });

    it('rolls the private money up under a placeholder in the goal flow and the payee list', async () => {
      const goal = await as(owner, request(server()).post('/goals'))
        .send({ name: 'Anniversary', targetAmount: 500 })
        .expect(201);
      await as(owner, request(server()).post('/budgets'))
        .send({
          name: 'Hidden',
          categoryId: privateCategoryId,
          limitAmount: 100,
          periodType: 'monthly',
          goalId: goal.body.id,
        })
        .expect(201);
      const flow = await both(account =>
        as(account, request(server()).get(`/goals/${goal.body.id}/flow?month=2026-12`)),
      );
      expect(named(flow.theirs)).toBe(false);
      expect(named(flow.mine)).toBe(true);
      // Same money either way: only the name went.
      expect(flow.theirs.body.actualTotal).toBe(flow.mine.body.actualTotal);

      const payee = (res: request.Response) =>
        res.body.data.find((row: { name: string }) => /jewellery/i.test(row.name));
      const payees = await both(account =>
        as(account, request(server()).get('/payees?search=Jewel')),
      );
      expect(payee(payees.mine)).toMatchObject({ transactionCount: 1, lastSeen: '2026-12-14' });
      expect(payee(payees.theirs)).toMatchObject({ transactionCount: 0, lastSeen: null });
    });

    it('detects no subscription named after a private merchant', async () => {
      for (const date of ['2026-08-14', '2026-09-14']) {
        const statement = await as(owner, request(server()).post('/statements/manual-expense'))
          .field('amount', '9.99')
          .field('currency', 'EUR')
          .field('merchant', 'Secret Streaming')
          .field('categoryId', giftsCategoryId)
          .field('date', date)
          .expect(201);
        const [{ id }] = await dataSource.query(
          'SELECT id FROM transactions WHERE statement_id = $1',
          [statement.body.id],
        );
        await makePrivate(id);
      }

      await app.get(SubscriptionDetectionService).runDetection(owner.workspaceId);

      const subscriptions = await as(owner, request(server()).get('/subscriptions')).expect(200);
      expect(named(subscriptions, /secret streaming/i)).toBe(false);
    });

    it('keeps it off the dashboard, the reports and the exports', async () => {
      const month = { dateFrom: '2026-12-01', dateTo: '2026-12-31' };
      // Each names expense merchants to the owner; the daily report and the
      // cash-flow map only name income and categories, so they just must not leak.
      const quiet: Array<(account: E2eAccount) => request.Test> = [
        account => as(account, request(server()).get('/reports/daily?date=2026-12-14')),
        account =>
          as(account, request(server()).get('/reports/cash-flow-map?dateFrom=2026-12-01&dateTo=2026-12-31')),
      ];
      for (const route of quiet) {
        expect(named((await both(route)).theirs)).toBe(false);
      }
      const owned: Array<(account: E2eAccount) => request.Test> = [
        account => as(account, request(server()).get('/dashboard?range=month&date=2026-12-14')),
        account => as(account, request(server()).get('/reports/monthly?year=2026&month=12')),
        account =>
          as(account, request(server()).post('/reports/custom')).send({
            ...month,
            groupBy: 'counterparty',
          }),
        account => as(account, request(server()).get('/reports/statements/summary?days=3650')),
        account =>
          as(account, request(server()).get('/reports/spend-flow?dateFrom=2026-12-01&dateTo=2026-12-31')),
        account =>
          as(account, request(server()).post('/reports/workspace-export')).send({ format: 'csv' }),
      ];
      for (const route of owned) {
        const { mine, theirs } = await both(route);
        expect(named(theirs)).toBe(false);
        expect(named(mine)).toBe(true);
      }

      // A filter cannot ask about it either: the keyword finds nothing for the partner.
      const keyword = await both(account =>
        as(
          account,
          request(server()).get(
            '/reports/top-categories?dateFrom=2026-12-01&dateTo=2026-12-31&keywords=jewel',
          ),
        ),
      );
      expect(keyword.mine.body.categories.length).toBeGreaterThan(0);
      expect(keyword.theirs.body.categories).toEqual([]);

      // A generated report stays in the workspace's history: nobody's private details in it.
      const register = await both(account =>
        as(account, request(server()).post('/reports/preview')).send({
          templateId: 'transaction-register',
          ...month,
          format: 'csv',
        }),
      );
      expect(register.mine.text).toContain('70');
      expect(named(register.mine)).toBe(false);
      expect(named(register.theirs)).toBe(false);
    });

    it('keeps the notes on a private row between the owner and the row', async () => {
      await as(owner, request(server()).post('/notes'))
        .send({ entityType: 'transaction', entityId: ids.gift, body: 'Necklace, anniversary' })
        .expect(201);
      const own = await as(
        owner,
        request(server()).get(`/notes?entityType=transaction&entityId=${ids.gift}`),
      ).expect(200);
      expect(own.body.items).toHaveLength(1);

      await as(
        partner,
        request(server()).get(`/notes?entityType=transaction&entityId=${ids.gift}`),
      ).expect(404);
      await as(partner, request(server()).post('/notes'))
        .send({ entityType: 'transaction', entityId: ids.gift, body: 'what was it?' })
        .expect(404);
    });

    it('files the tax of a private row on the VAT return without its counterparty', async () => {
      await as(owner, request(server()).patch(`/workspaces/${owner.workspaceId}`))
        .send({ currency: 'EUR' })
        .expect(200);
      await as(owner, request(server()).put('/tax/settings/jurisdiction'))
        .send({ code: 'DE', effectiveFrom: '2025-01-01' })
        .expect(200);
      const statement = await as(owner, request(server()).post('/statements/manual-expense'))
        .field('amount', '119')
        .field('currency', 'EUR')
        .field('merchant', 'Secret Pharmacy')
        .field('categoryId', giftsCategoryId)
        .field('date', '2026-03-10')
        .expect(201);
      const [{ id }] = await dataSource.query(
        'SELECT id FROM transactions WHERE statement_id = $1',
        [statement.body.id],
      );
      await makePrivate(id);

      const returns = await both(account =>
        as(
          account,
          request(server()).get('/tax/returns/preview?periodStart=2026-03-01&periodEnd=2026-03-31'),
        ),
      );
      for (const res of [returns.mine, returns.theirs]) {
        expect(res.body.lines.map((line: { transactionId: string }) => line.transactionId)).toContain(
          id,
        );
        expect(named(res, /pharmacy/i)).toBe(false);
      }
      expect(returns.theirs.body.inputTax).toBe(returns.mine.body.inputTax);
    });
  });

  describe('splitting a private row', () => {
    const codeOf = (res: request.Response) => res.body.error?.code ?? res.body.code;
    const split = (account: E2eAccount, id: string) =>
      as(account, request(server()).post(`/transactions/${id}/split`)).send({
        parts: [{ amount: 25 }, { amount: 15 }],
      });
    const unsplit = (account: E2eAccount, id: string) =>
      as(account, request(server()).post(`/transactions/${id}/unsplit`));
    const privateRow = async (merchant: string) => {
      const id = await bookExpense(merchant, '40');
      await as(owner, request(server()).put(`/transactions/${id}`))
        .send({ ownerMemberId })
        .expect(200);
      await as(owner, request(server()).put(`/transactions/${id}`))
        .send({ isPrivate: true })
        .expect(200);
      return id;
    };

    it('lets only the owner split it, and keeps every part private', async () => {
      const id = await privateRow('Example Florist - Bouquet');

      const refused = await split(partner, id).expect(403);
      expect(codeOf(refused)).toBe('TRANSACTION_SPLIT_PRIVATE_NOT_OWNER');

      const parts = (await split(owner, id).expect(200)).body as Array<{ id: string }>;
      const partIds = parts.map(part => part.id);
      const mine = (await listFor(owner)).filter(tx => partIds.includes(tx.id));
      expect(mine.map(tx => [tx.isPrivate, tx.privateCategoryId])).toEqual([
        [true, giftsCategoryId],
        [true, giftsCategoryId],
      ]);
      const theirs = (await listFor(partner)).filter(tx => partIds.includes(tx.id));
      expect(theirs.map(tx => tx.counterpartyName)).toEqual(['—', '—']);
    });

    it('files a part’s own category behind Private, where only the owner reads it', async () => {
      const id = await privateRow('Example Pharmacy - Vitamins');
      const categories = await as(owner, request(server()).get('/categories?type=expense')).expect(
        200,
      );
      const other = categories.body.find((c: { id: string }) => c.id !== giftsCategoryId).id;
      const before = (await listFor(owner)).find(tx => tx.id === id);

      const parts = (
        await as(owner, request(server()).post(`/transactions/${id}/split`))
          .send({ parts: [{ amount: 25, categoryId: other }, { amount: 15 }] })
          .expect(200)
      ).body as Array<{ id: string }>;
      const partIds = parts.map(part => part.id);

      const inSplitOrder = (rows: ListedTransaction[]) =>
        partIds.map(partId => rows.find(tx => tx.id === partId));
      const mine = inSplitOrder(await listFor(owner));
      expect(mine.map(tx => [tx?.categoryId, tx?.privateCategoryId])).toEqual([
        [before?.categoryId, other],
        [before?.categoryId, giftsCategoryId],
      ]);
      const theirs = inSplitOrder(await listFor(partner));
      expect(theirs.map(tx => tx?.categoryId)).toEqual([before?.categoryId, before?.categoryId]);
    });

    it('lets nobody else put a group back together while one part is private', async () => {
      const id = await bookExpense('Example Hardware - Nails', '40');
      await as(owner, request(server()).put(`/transactions/${id}`))
        .send({ ownerMemberId })
        .expect(200);
      const [first, second] = (await split(owner, id).expect(200)).body as Array<{ id: string }>;
      await as(owner, request(server()).put(`/transactions/${first.id}`))
        .send({ isPrivate: true })
        .expect(200);

      // Asked through the part the partner can read, the private one is still in the group.
      const refused = await unsplit(partner, second.id).expect(403);
      expect(codeOf(refused)).toBe('TRANSACTION_SPLIT_PRIVATE_NOT_OWNER');
      const parts = await as(owner, request(server()).get(`/transactions/${id}/split`)).expect(200);
      expect(parts.body).toHaveLength(2);

      const merged = await unsplit(owner, second.id).expect(200);
      expect(merged.body.splitGroupId).toBeNull();
    });
  });

  describe('turning privacy off', () => {
    it('gives the row its own category back', async () => {
      await as(owner, request(server()).put(`/transactions/${ids.gift}`))
        .send({ isPrivate: false })
        .expect(200);

      const mine = (await listFor(owner)).find(tx => tx.id === ids.gift);
      expect(mine?.isPrivate).toBe(false);
      expect(mine?.categoryId).toBe(giftsCategoryId);
      expect(mine?.privateCategoryId).toBeNull();

      const theirs = (await listFor(partner)).find(tx => tx.id === ids.gift);
      expect(theirs?.counterpartyName).toBe('Jewellery shop');
    });
  });
});
