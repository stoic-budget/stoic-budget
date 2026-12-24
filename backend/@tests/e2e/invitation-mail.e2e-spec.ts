import type { Mock } from 'vitest';
import * as nodemailerMock from 'nodemailer';
// No mail leaves the test: with SMTP_* set, the transport takes every message.
vi.mock('nodemailer', () => {
  const sendMail = vi.fn(async () => ({ messageId: 'test' }));
  const mock = { createTransport: vi.fn(() => ({ sendMail })), sendMail };
  return { ...mock, default: mock };
});
// The invitation template is TSX, which the e2e transform does not compile.
vi.mock('../../src/emails/workspace-invitation.email', () => ({
  WorkspaceInvitationEmail: () => null,
  workspaceInvitationEmailText: () => 'invitation',
}));
vi.mock('@react-email/render', () => ({ render: async () => '<p>invitation</p>' }));

import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { Schema } from 'effect';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { InvitationSent, WorkspaceOverview } from '../../src/contracts';
import { deleteUserByEmail, type E2eAccount, e2eTestingModule, registerAccount } from './helpers/e2e-app';

const transport = nodemailerMock as unknown as { sendMail: Mock };

const decode = <S extends Schema.Top>(schema: S, body: unknown) =>
  Schema.decodeUnknownSync(schema as unknown as Schema.Codec<S['Type'], unknown>)(body);

/**
 * #1887: inviting someone on a server that cannot send mail said "Invitation
 * sent". The answer now says what became of the e-mail, and the invitation
 * with its link stands either way, so the owner can copy it.
 */
describe('Invitation mail that cannot be sent is said, not promised (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let owner: E2eAccount;
  const stamp = Date.now();
  const ownerEmail = `invite-mail-owner-${stamp}@example.com`;
  const invitee = (name: string) => `invite-mail-${name}-${stamp}@example.com`;
  const previous = { host: process.env.SMTP_HOST, from: process.env.SMTP_FROM };

  const withoutServerMail = () => {
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_FROM;
  };
  const withServerMail = () => {
    process.env.SMTP_HOST = 'smtp.example.co.il';
    process.env.SMTP_FROM = 'noreply@example.co.il';
  };
  const invite = async (email: string) => {
    const res = await request(app.getHttpServer())
      .post(`/workspaces/${owner.workspaceId}/invitations`)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-workspace-id', owner.workspaceId)
      .send({ email, role: 'member' })
      .expect(201);
    return decode(InvitationSent, res.body);
  };
  const pending = async () => {
    const res = await request(app.getHttpServer())
      .get('/workspaces/me')
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    return decode(WorkspaceOverview, res.body).invitations;
  };

  beforeAll(async () => {
    const moduleFixture = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    owner = await registerAccount(app, ownerEmail, 'Member One');
  });

  afterEach(() => {
    process.env.SMTP_HOST = previous.host;
    process.env.SMTP_FROM = previous.from;
    if (previous.host === undefined) delete process.env.SMTP_HOST;
    if (previous.from === undefined) delete process.env.SMTP_FROM;
    transport.sendMail.mockReset();
    transport.sendMail.mockImplementation(async () => ({ messageId: 'test' }));
  });

  afterAll(async () => {
    await deleteUserByEmail(dataSource, ownerEmail);
    await app?.close();
  });

  it('with no mail set up, says so and keeps the invitation with its link', async () => {
    withoutServerMail();
    const email = invitee('no-server');

    const answered = await invite(email);

    expect(answered.mail).toBe('no-mail-server');
    expect(transport.sendMail).not.toHaveBeenCalled();
    // The link's host follows each request, so compare what it points to.
    const row = (await pending()).find(item => item.email === email);
    expect(row?.token).toBe(answered.invitation.token);
    expect(row?.link).toMatch(new RegExp(`/invite/${answered.invitation.token}$`));
  });

  it('when the mail server refuses it, says failed and keeps the invitation', async () => {
    withServerMail();
    // Rejects every call: attemptWithRetry retries only timeouts, so one refusal is final.
    transport.sendMail.mockRejectedValue(new Error('550 mailbox unavailable'));
    const email = invitee('refused');

    const answered = await invite(email);

    expect(answered.mail).toBe('failed');
    expect(transport.sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: email }));
    expect((await pending()).some(item => item.email === email)).toBe(true);
  });

  it('says sent when the mail went out', async () => {
    withServerMail();
    const email = invitee('sent');

    await expect(invite(email)).resolves.toMatchObject({ mail: 'sent', renewed: false });
    expect(transport.sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: email }));
  });

  // Resend and the Invite form send the same request: the same address twice.
  it('inviting a pending address again with no mail set up says so, and that it was renewed', async () => {
    withoutServerMail();
    const email = invitee('resend');
    const first = await invite(email);

    const again = await invite(email);

    expect(first.renewed).toBe(false);
    expect(again).toMatchObject({ mail: 'no-mail-server', renewed: true });
    expect(again.invitation.id).toBe(first.invitation.id);
    expect(again.invitation.token).not.toBe(first.invitation.token);
    // The page tells the owner a link copied before stops working: it does.
    await request(app.getHttpServer())
      .get(`/workspaces/invitations/${first.invitation.token}`)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/workspaces/invitations/${again.invitation.token}`)
      .expect(200);
    const row = (await pending()).find(item => item.email === email);
    expect(row?.token).toBe(again.invitation.token);
  });

  it('inviting a pending address again with mail set up sends it and says it was renewed', async () => {
    withServerMail();
    const email = invitee('resend-sent');
    await invite(email);
    transport.sendMail.mockClear();

    const again = await invite(email);

    expect(again).toMatchObject({ mail: 'sent', renewed: true });
    expect(transport.sendMail).toHaveBeenCalledTimes(1);
    expect(transport.sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: email }));
  });
});
