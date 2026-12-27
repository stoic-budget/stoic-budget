import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { renderNotification } from '../../src/modules/notifications/notification-translations';
import { renderTelegramMessage } from '../../src/modules/telegram/telegram-translations';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

type BotCall = { method: string; body: Record<string, any> };

/**
 * The language picker keeps a language per workspace (#1780). Messages the
 * server writes follow it: a notification is in the language its reader picked
 * in that workspace, and the bot answers in the one picked in the workspace the
 * chat is connected in. One workspace's pick never reaches another's.
 */
describe('Server messages follow the language picker (e2e)', () => {
  const stamp = Date.now();
  const secret = `lang-e2e-${stamp}`;
  const botToken = `lang-bot-${stamp}`;
  const chatId = String(7_100_000_000 + (stamp % 1_000_000));
  const emails = { reader: `lang-reader-${stamp}@example.com`, host: `lang-host-${stamp}@example.com` };
  const joinerName = 'Member Five';
  let app: INestApplication;
  let dataSource: DataSource;
  let events: EventEmitter2;
  let reader: E2eAccount;
  let host: E2eAccount;
  const calls: BotCall[] = [];
  const realFetch = globalThis.fetch;
  const previous = {
    secret: process.env.TELEGRAM_WEBHOOK_SECRET,
    token: process.env.TELEGRAM_BOT_TOKEN,
  };

  const server = () => app.getHttpServer();
  const as = (account: E2eAccount, workspaceId: string, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`).set('x-workspace-id', workspaceId);
  const pick = (workspaceId: string, locale: string) =>
    as(reader, workspaceId, request(server()).put(`/workspaces/${workspaceId}/locale`))
      .send({ locale })
      .expect(200);
  const joinedTitles = async (workspaceId: string) =>
    (await as(reader, workspaceId, request(server()).get('/notifications')).expect(200)).body.items
      .filter((item: { type: string }) => item.type === 'member.joined')
      .map((item: { title: string; message: string }) => `${item.title} / ${item.message}`);
  const rendered = (locale: string) => {
    const { title, message } = renderNotification(locale, 'member.joined', { memberName: joinerName });
    return `${title} / ${message}`;
  };

  beforeAll(async () => {
    process.env.TELEGRAM_WEBHOOK_SECRET = secret;
    process.env.TELEGRAM_BOT_TOKEN = botToken;
    // No message leaves the test: the Bot API is answered here.
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (!url.startsWith(`https://api.telegram.org/bot${botToken}/`)) return realFetch(input, init);
      calls.push({ method: url.slice(url.lastIndexOf('/') + 1), body: JSON.parse(String(init?.body ?? '{}')) });
      return new Response(JSON.stringify({ ok: true, result: { message_id: calls.length } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    events = moduleFixture.get(EventEmitter2);
    reader = await registerAccount(app, emails.reader, 'Member One');
    host = await registerAccount(app, emails.host, 'Member Two');
    // The reader is also a member of the host's workspace.
    await dataSource.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'member')`,
      [host.workspaceId, reader.userId],
    );
  });

  afterAll(async () => {
    globalThis.fetch = realFetch;
    process.env.TELEGRAM_WEBHOOK_SECRET = previous.secret;
    process.env.TELEGRAM_BOT_TOKEN = previous.token;
    if (dataSource) {
      await dataSource.query('DELETE FROM workspace_members WHERE workspace_id = $1 AND user_id = $2', [
        host.workspaceId,
        reader.userId,
      ]);
      await deleteUserByEmail(dataSource, emails.reader);
      await deleteUserByEmail(dataSource, emails.host);
    }
    await app.close();
  });

  it('writes a notification in the language its reader picked in that workspace', async () => {
    await pick(reader.workspaceId, 'de');
    await pick(host.workspaceId, 'fr');

    // Someone joins each workspace; the host is the one joining their own, so only the reader is told there.
    await events.emitAsync('member.joined', {
      workspaceId: reader.workspaceId,
      memberId: host.userId,
      memberName: joinerName,
    });
    await events.emitAsync('member.joined', {
      workspaceId: host.workspaceId,
      memberId: host.userId,
      memberName: joinerName,
    });

    expect(rendered('de')).not.toBe(rendered('en'));
    expect(await joinedTitles(reader.workspaceId)).toEqual([rendered('de')]);
    expect(await joinedTitles(host.workspaceId)).toEqual([rendered('fr')]);
    // Neither pick changed the account's own language.
    const me = await as(reader, reader.workspaceId, request(server()).get('/auth/me')).expect(200);
    expect(me.body.locale).toBe('en');
  });

  it('answers in Telegram in the language picked in the workspace the chat is connected in', async () => {
    await pick(reader.workspaceId, 'de');
    // Picked last, in another workspace; the account itself stays English.
    await pick(host.workspaceId, 'fr');
    await dataSource.query(
      'UPDATE users SET telegram_id = $1, telegram_chat_id = $1, telegram_workspace_id = $2 WHERE id = $3',
      [chatId, reader.workspaceId, reader.userId],
    );

    await request(server())
      .post('/telegram/webhook')
      .set('x-telegram-bot-api-secret-token', secret)
      .send({
        update_id: Math.floor(Math.random() * 1e9),
        message: {
          message_id: 1,
          text: '/help',
          chat: { id: Number(chatId) },
          // Telegram's own client language must not win over the app's.
          from: { id: Number(chatId), language_code: 'en' },
        },
      })
      .expect(200);

    const replies = calls.filter(call => call.method === 'sendMessage' && call.body.chat_id === chatId);
    expect(replies).toHaveLength(1);
    expect(replies[0].body.text).toContain(renderTelegramMessage('de', 'help'));
    expect(renderTelegramMessage('de', 'help')).not.toBe(renderTelegramMessage('en', 'help'));
  });
});
