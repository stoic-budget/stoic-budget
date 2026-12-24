import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { User, UserRole } from '../../src/entities/user.entity';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * `PUT /users/:id` edits the profile. The e-mail address is not part of it:
 * it changes only through `PATCH /users/me/email` and the link sent to the
 * new address, or anyone could take an address they cannot read.
 */
describe('Users (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const stamp = Date.now();
  const emails: Record<string, string> = {
    user: `users-user-${stamp}@example.com`,
    admin: `users-admin-${stamp}@example.com`,
    taken: `users-taken-${stamp}@example.com`,
  };
  let user: E2eAccount;
  let admin: E2eAccount;

  const as = (account: E2eAccount, req: request.Test) =>
    req.set('Authorization', `Bearer ${account.token}`);
  const server = () => app.getHttpServer();

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get<DataSource>(DataSource);

    user = await registerAccount(app, emails.user, 'Plain User');
    admin = await registerAccount(app, emails.admin, 'Instance Admin');
    await dataSource.getRepository(User).update({ email: emails.admin }, { role: UserRole.ADMIN });
  });

  afterAll(async () => {
    if (dataSource) {
      for (const email of Object.values(emails)) {
        await deleteUserByEmail(dataSource, email);
      }
    }
    await app.close();
  });

  it('lets a user rename themselves', async () => {
    await as(user, request(server()).put(`/users/${user.userId}`))
      .send({ name: 'Renamed User' })
      .expect(200);

    const me = await as(user, request(server()).get('/users/me')).expect(200);
    expect(me.body.name).toBe('Renamed User');
  });

  it('refuses an e-mail change without the confirmation link', async () => {
    await as(user, request(server()).put(`/users/${user.userId}`))
      .send({ email: emails.taken })
      .expect(400);

    const me = await as(user, request(server()).get('/users/me')).expect(200);
    expect(me.body.email).toBe(emails.user);
  });

  it('refuses it to an instance admin as well', async () => {
    await as(admin, request(server()).put(`/users/${user.userId}`))
      .send({ email: emails.taken })
      .expect(400);

    const stored = await dataSource.getRepository(User).findOneByOrFail({ id: user.userId });
    expect(stored.email).toBe(emails.user);
  });

  // #1786: the role used to be set to undefined and Object.assign blanked it, so
  // the answer drifted from its contract (500 outside production).
  it('ignores a role in a non-admin self-update and answers the stored role', async () => {
    const res = await as(user, request(server()).put(`/users/${user.userId}`))
      .send({ role: 'admin', permissions: ['user.manage'], name: 'Member One' })
      .expect(200);

    expect(res.body.role).toBe(UserRole.USER);
    const stored = await dataSource.getRepository(User).findOneByOrFail({ id: user.userId });
    expect(stored.role).toBe(UserRole.USER);
    expect(stored.permissions ?? []).not.toContain('user.manage');
    expect(stored.name).toBe('Member One');
  });

  it('refuses a name of spaces only and keeps the stored one', async () => {
    await as(user, request(server()).put(`/users/${user.userId}`)).send({ name: '   ' }).expect(400);
    await as(user, request(server()).patch('/users/me/preferences')).send({ name: '   ' }).expect(400);

    const stored = await dataSource.getRepository(User).findOneByOrFail({ id: user.userId });
    expect(stored.name.trim()).not.toBe('');
  });

  it('refuses a sign-up whose name is spaces only', async () => {
    const email = `users-blank-${stamp}@example.com`;
    emails.blank = email;
    const res = await request(server())
      .post('/auth/register')
      .send({ email, password: 'Test123!@#', name: '   ' })
      .expect(400);

    expect(JSON.stringify(res.body)).toContain('name');
    expect(await dataSource.getRepository(User).countBy({ email })).toBe(0);
  });
});
