vi.mock('franc', () => ({
  franc: () => 'und',
}));

import { getQueueToken } from '@nestjs/bullmq';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import type { Queue } from 'bullmq';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { STATEMENT_PARSING_QUEUE } from '../../src/modules/parsing/queue/statement-parsing.queue';
import {
  MAX_DUPLICATE_QUESTIONS,
  TelegramDuplicateQuestionsService,
} from '../../src/modules/telegram/telegram-duplicate-questions.service';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/** Payees of the first export; the second words each differently, a day later. */
const PAYEES = [
  'ACME Store - Wireless Buds',
  'Contoso Bakery - Rye Loaf',
  'Northwind Taxi - Airport',
  'Fabrikam Books - Atlas',
  'Tailspin Toys - Kite Set',
  'Litware Cafe - Flat White',
];
const DOUBTFUL = PAYEES.length;
/** The bank's own id on both exports: a sure duplicate, nobody is asked. */
const SURE_REFERENCE = 'TX-0007';

const ofx = (first: boolean) => `OFXHEADER:100
DATA:OFXSGML
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS>
<CURDEF>EUR
<BANKACCTFROM><ACCTID>TGDUP1</BANKACCTFROM>
<BANKTRANLIST><DTSTART>20260301<DTEND>${first ? '20260320' : '20260321'}
${PAYEES.map((payee, index) => {
  const day = 10 + index + (first ? 0 : 1);
  const name = first ? payee : payee.toUpperCase().replace(' - ', ' ');
  return `<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>202603${day}<TRNAMT>-${20 + index}.00<NAME>${name}</STMTTRN>`;
}).join('\n')}
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260318<TRNAMT>-55.00<FITID>${SURE_REFERENCE}<NAME>${first ? 'Woodgrove Gym - March' : 'WOODGROVE GYM 0318'}</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

type BotCall = { method: string; body: Record<string, any> };

/**
 * After an upload, the person who uploaded it is asked in Telegram about each
 * doubtful duplicate, at most five times, and a tap on Yes or No settles it
 * the way Review would.
 */
describe('Telegram questions about doubtful duplicates (e2e)', () => {
  const secret = `telegram-dup-${Date.now()}`;
  const botToken = `e2e-bot-${Date.now()}`;
  const chatId = String(7_000_000_000 + (Date.now() % 1_000_000));
  let app: INestApplication;
  let dataSource: DataSource;
  let parsingQueue: Queue;
  const stamp = Date.now();
  const email = `telegram-dup-${stamp}@example.com`;
  const otherEmail = `telegram-dup-other-${stamp}@example.com`;
  let owner: E2eAccount;
  let other: E2eAccount;
  const calls: BotCall[] = [];
  const realFetch = globalThis.fetch;
  const previous = {
    secret: process.env.TELEGRAM_WEBHOOK_SECRET,
    token: process.env.TELEGRAM_BOT_TOKEN,
  };

  beforeAll(async () => {
    process.env.TELEGRAM_WEBHOOK_SECRET = secret;
    process.env.TELEGRAM_BOT_TOKEN = botToken;
    let messageId = 100;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (!url.startsWith(`https://api.telegram.org/bot${botToken}/`)) return realFetch(input, init);
      const method = url.slice(url.lastIndexOf('/') + 1);
      calls.push({ method, body: JSON.parse(String(init?.body ?? '{}')) });
      return new Response(JSON.stringify({ ok: true, result: { message_id: ++messageId } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    parsingQueue = moduleFixture.get(getQueueToken(STATEMENT_PARSING_QUEUE));
    owner = await registerAccount(app, email, 'Dup Owner');
    other = await registerAccount(app, otherEmail, 'Dup Other');
  });

  afterAll(async () => {
    globalThis.fetch = realFetch;
    process.env.TELEGRAM_WEBHOOK_SECRET = previous.secret;
    process.env.TELEGRAM_BOT_TOKEN = previous.token;
    if (dataSource) {
      await deleteUserByEmail(dataSource, email);
      await deleteUserByEmail(dataSource, otherEmail);
    }
    await app.close();
  });

  const link = (account: E2eAccount, chat: string | null) =>
    dataSource.query(
      `UPDATE users SET telegram_id = $1, telegram_chat_id = $1, telegram_workspace_id = $2
       WHERE id = (SELECT user_id FROM workspace_members WHERE workspace_id = $2 LIMIT 1)`,
      [chat, account.workspaceId],
    );

  let uploads = 0;
  async function upload(account: E2eAccount, file: string): Promise<string> {
    const uploaded = await request(app.getHttpServer())
      .post('/statements')
      .set('Authorization', `Bearer ${account.token}`)
      .set('x-workspace-id', account.workspaceId)
      .attach('file', Buffer.from(file, 'utf-8'), {
        filename: `tg-dup-${++uploads}.ofx`,
        contentType: 'application/octet-stream',
      })
      .expect(201);
    const id = uploaded.body.id as string;
    for (let attempt = 0; attempt < 60; attempt += 1) {
      const [row]: Array<{ status: string }> = await dataSource.query(
        'SELECT status FROM statements WHERE id = $1',
        [id],
      );
      const job = await parsingQueue.getJobState(id);
      if (
        ['completed', 'needs_review', 'error'].includes(row.status) &&
        ['completed', 'failed', 'unknown'].includes(job)
      ) {
        break;
      }
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    return id;
  }

  const sent = () => calls.filter(call => call.method === 'sendMessage' && call.body.chat_id === chatId);
  const waitFor = async (check: () => boolean) => {
    for (let attempt = 0; attempt < 40 && !check(); attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  };
  const tap = (data: string, messageId = 555) =>
    request(app.getHttpServer())
      .post('/telegram/webhook')
      .set('x-telegram-bot-api-secret-token', secret)
      .send({
        update_id: Math.floor(Math.random() * 1e9),
        callback_query: {
          id: `cb-${data}`,
          from: { id: Number(chatId), language_code: 'en' },
          message: { message_id: messageId, chat: { id: Number(chatId) } },
          data,
        },
      })
      .expect(200);
  const row = async (id: string) =>
    (
      await dataSource.query(
        'SELECT is_duplicate, is_verified, duplicate_of_id FROM transactions WHERE id = $1',
        [id],
      )
    )[0];
  const idOf = (data: string) => data.split(':')[2];

  let questions: BotCall[];
  let secondStatementId: string;
  let firstStatementId: string;

  it('asks at most five questions after an upload, and says how many more wait in Review', async () => {
    await link(owner, chatId);
    firstStatementId = await upload(owner, ofx(true));
    expect(sent()).toHaveLength(0);

    secondStatementId = await upload(owner, ofx(false));
    await waitFor(() => sent().length >= MAX_DUPLICATE_QUESTIONS + 1);

    questions = sent().filter(call => call.body.reply_markup);
    expect(questions).toHaveLength(MAX_DUPLICATE_QUESTIONS);
    for (const question of questions) {
      const [[yes], [no]] = question.body.reply_markup.inline_keyboard;
      expect(yes.callback_data).toMatch(/^dup:y:[0-9a-f-]{36}$/);
      expect(no.callback_data).toBe(yes.callback_data.replace('dup:y:', 'dup:n:'));
      expect(question.body.text).toMatch(/% alike/);
    }
    expect(questions[0].body.text).toContain(PAYEES[0]);
    const [sure]: Array<{ id: string; is_duplicate: boolean }> = await dataSource.query(
      'SELECT id, is_duplicate FROM transactions WHERE statement_id = $1 AND document_number = $2',
      [secondStatementId, SURE_REFERENCE],
    );
    expect(sure.is_duplicate).toBe(true);
    expect(sent().some(call => JSON.stringify(call.body).includes(sure.id))).toBe(false);
    const more = sent().find(call => !call.body.reply_markup);
    expect(more?.body.text).toContain(`${DOUBTFUL - MAX_DUPLICATE_QUESTIONS} more`);
  });

  it('"No, keep both" makes the row an ordinary one and settles the buttons', async () => {
    const id = idOf(questions[0].body.reply_markup.inline_keyboard[1][0].callback_data);
    await tap(`dup:n:${id}`, 901);

    expect(await row(id)).toMatchObject({ is_duplicate: false, duplicate_of_id: null });
    const edit = calls.find(
      call => call.method === 'editMessageReplyMarkup' && call.body.message_id === 901,
    );
    expect(edit?.body.reply_markup.inline_keyboard[0][0]).toEqual({
      text: '✓ Kept both',
      callback_data: 'dup:done',
    });
  });

  it('"Yes" leaves it flagged and stops the asking, and a second tap changes nothing', async () => {
    const id = idOf(questions[1].body.reply_markup.inline_keyboard[0][0].callback_data);
    await tap(`dup:y:${id}`);
    expect(await row(id)).toMatchObject({ is_duplicate: true, is_verified: true });

    await tap(`dup:n:${id}`);
    expect(await row(id)).toMatchObject({ is_duplicate: true, is_verified: true });
    const answers = calls.filter(call => call.method === 'answerCallbackQuery');
    expect(answers.at(-1)?.body.text).toBe('Already settled in the app');
  });

  it('Yes and No tapped at once: one answer wins, the row is never left counted and reviewed', async () => {
    const id = idOf(questions[2].body.reply_markup.inline_keyboard[0][0].callback_data);
    await Promise.all([tap(`dup:y:${id}`), tap(`dup:n:${id}`)]);

    const settled = await row(id);
    expect([
      { is_duplicate: true, is_verified: true },
      { is_duplicate: false, is_verified: false },
    ]).toContainEqual({ is_duplicate: settled.is_duplicate, is_verified: settled.is_verified });
  });

  it("refuses a row of another workspace, whatever the button says", async () => {
    await upload(other, ofx(true));
    await upload(other, ofx(false));
    const [theirs]: Array<{ id: string }> = await dataSource.query(
      `SELECT t.id FROM transactions t WHERE t.workspace_id = $1 AND t.is_duplicate = true LIMIT 1`,
      [other.workspaceId],
    );
    expect(theirs).toBeDefined();

    await tap(`dup:y:${theirs.id}`);

    expect(await row(theirs.id)).toMatchObject({ is_duplicate: true, is_verified: false });
    const answers = calls.filter(call => call.method === 'answerCallbackQuery');
    expect(answers.at(-1)?.body.text).toBe('Could not save the answer. Try in Review.');
  });

  it('asks nobody whose chat is linked to another workspace', async () => {
    const [{ user_id: userId }]: Array<{ user_id: string }> = await dataSource.query(
      'SELECT user_id FROM workspace_members WHERE workspace_id = $1 LIMIT 1',
      [owner.workspaceId],
    );
    const questionsService = app.get(TelegramDuplicateQuestionsService);
    // Only the statement asked about: the first export flagged nothing.
    expect(await questionsService.ask(owner.workspaceId, firstStatementId, userId)).toBe(0);
    // Still doubtful rows left in the second export: asked again while linked here.
    expect(await questionsService.ask(owner.workspaceId, secondStatementId, userId)).toBeGreaterThan(0);

    await dataSource.query('UPDATE users SET telegram_workspace_id = $1 WHERE id = $2', [
      other.workspaceId,
      userId,
    ]);
    expect(await questionsService.ask(owner.workspaceId, secondStatementId, userId)).toBe(0);
  });
});
