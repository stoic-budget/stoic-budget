import * as nodemailerMock from 'nodemailer';
import type { Mock } from 'vitest';
// No mail leaves the test: with SMTP_* set, the transport takes every message.
vi.mock('nodemailer', () => {
  const sendMail = vi.fn(async () => ({ messageId: 'test' }));
  const mock = { createTransport: vi.fn(() => ({ sendMail })), sendMail };
  return { ...mock, default: mock };
});

import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { Schema } from 'effect';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { EmailChangeRequested, ResetLinkRequested } from '../../src/contracts';
import { deleteUserByEmail, type E2eAccount, e2eTestingModule, registerAccount } from './helpers/e2e-app';

const transport = nodemailerMock as unknown as { sendMail: Mock };
/** `registerAccount` signs every account up with this password. */
const PASSWORD = 'Test123!@#';

/** The answer after a 200, decoded by its contract. */
const answer = async <S extends Schema.Top>(schema: S, pending: request.Test) => {
  const res = await pending.expect(200);
  return Schema.decodeUnknownSync(schema as unknown as Schema.Codec<S['Type'], unknown>)(res.body);
};

/**
 * #1782: on a server with no mail set up, the e-mail change and the reset
 * request say no mail can go out, instead of "we sent a link". The reset answer
 * stays the same for every address, so it still tells nobody which ones exist.
 */
describe('Mail that cannot be sent is said, not promised (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let member: E2eAccount;
  const stamp = Date.now();
  const emails = [`no-mail-member-1-${stamp}@example.com`];
  const unknown = `no-mail-nobody-${stamp}@example.com`;
  const previous = { host: process.env.SMTP_HOST, from: process.env.SMTP_FROM };

  const withoutServerMail = () => {
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_FROM;
  };
  const withServerMail = () => {
    process.env.SMTP_HOST = 'smtp.example.co.il';
    process.env.SMTP_FROM = 'noreply@example.co.il';
  };
  const forgot = (email: string) =>
    answer(
      ResetLinkRequested,
      request(app.getHttpServer()).post('/auth/forgot-password').send({ email }),
    );
  const changeEmail = (email: string) => {
    emails.push(email);
    return answer(
      EmailChangeRequested,
      request(app.getHttpServer())
        .patch('/users/me/email')
        .set('Authorization', `Bearer ${member.token}`)
        .send({ email, currentPassword: PASSWORD }),
    );
  };

  beforeAll(async () => {
    const moduleFixture = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    member = await registerAccount(app, emails[0], 'Member One');
  });

  afterEach(() => {
    process.env.SMTP_HOST = previous.host;
    process.env.SMTP_FROM = previous.from;
    if (previous.host === undefined) delete process.env.SMTP_HOST;
    if (previous.from === undefined) delete process.env.SMTP_FROM;
    transport.sendMail.mockClear();
  });

  afterAll(async () => {
    for (const email of emails) await deleteUserByEmail(dataSource, email);
    await app?.close();
  });

  it('the e-mail change says no confirmation link went out', async () => {
    withoutServerMail();
    const next = `no-mail-member-1-new-${stamp}@example.com`;

    const answered = await changeEmail(next);

    expect(answered).toMatchObject({ email: next, mail: 'no-mail-server' });
    expect(answered.message).not.toMatch(/we sent/i);
    expect(transport.sendMail).not.toHaveBeenCalled();
  });

  it('the e-mail change says the link was sent when it was', async () => {
    withServerMail();
    const next = `no-mail-member-1-other-${stamp}@example.com`;

    await expect(changeEmail(next)).resolves.toMatchObject({ email: next, mail: 'sent' });
    expect(transport.sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: next }));
  });

  it.each([
    ['no mail set up', withoutServerMail, false],
    ['mail set up', withServerMail, true],
  ])('the reset answer, %s, is the same for a known and an unknown address', async (_, arrange, sends) => {
    arrange();

    const known = await forgot(member.email);
    const stranger = await forgot(unknown);

    expect(known).toEqual({ serverSendsMail: sends, message: expect.any(String) });
    expect(stranger).toEqual(known);
  });
});
