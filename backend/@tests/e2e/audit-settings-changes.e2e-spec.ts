import { type INestApplication, ValidationPipe } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import {
  deleteUserByEmail,
  type E2eAccount,
  e2eTestingModule,
  registerAccount,
} from './helpers/e2e-app';

/**
 * Tax and profile settings leave a trace in the audit log (#1391): the income-tax
 * set-aside, a "Re-apply tax rules" by hand, and a change of name, language or date
 * format. A theme switch is look and feel, not a setting the log needs.
 */
describe('Audit log of tax and profile settings (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `audit-settings-${Date.now()}@example.com`;
  let owner: E2eAccount;

  const as = (req: request.Test) =>
    req.set('Authorization', `Bearer ${owner.token}`).set('x-workspace-id', owner.workspaceId);
  const events = (): Promise<
    Array<{ entity_type: string; entity_id: string; diff: unknown; meta: Record<string, unknown> }>
  > =>
    dataSource.query(
      `SELECT entity_type, entity_id, diff, meta FROM audit_events
        WHERE workspace_id = $1 AND action = 'update' ORDER BY created_at`,
      [owner.workspaceId],
    );

  beforeAll(async () => {
    const moduleFixture: TestingModule = await e2eTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    owner = await registerAccount(app, email, 'Member One');
  }, 120_000);

  afterAll(async () => {
    if (dataSource) await deleteUserByEmail(dataSource, email);
    await app?.close();
  });

  it('logs the tax set-aside and a re-apply of the tax rules', async () => {
    const server = app.getHttpServer();
    await as(request(server).put('/tax/settings/reserve'))
      .send({ percent: 20, paymentsCategoryId: null })
      .expect(200);
    const reassessed = await as(request(server).post('/tax/settings/reassess')).send({}).expect(201);

    const workspace = (await events()).filter(event => event.entity_type === 'workspace');
    expect(workspace).toEqual([
      expect.objectContaining({
        entity_id: owner.workspaceId,
        diff: {
          before: { taxReserve: null },
          after: { taxReserve: { percent: 20, paymentsCategoryId: null } },
        },
      }),
      expect.objectContaining({
        meta: expect.objectContaining({
          taxReassessed: reassessed.body.reassessed,
          from: null,
        }),
      }),
    ]);
  });

  it('logs a change of name and date format, and not a theme switch', async () => {
    const server = app.getHttpServer();
    await as(request(server).patch('/users/me/preferences'))
      .send({ name: 'Member Renamed', dateFormat: 'dmy' })
      .expect(200);
    await as(request(server).patch('/users/me/preferences'))
      .send({ themePreference: 'dark' })
      .expect(200);

    const user = (await events()).filter(event => event.entity_type === 'user');
    expect(user).toHaveLength(1);
    expect(user[0]).toMatchObject({
      entity_id: owner.userId,
      diff: {
        before: { name: 'Member One', dateFormat: 'auto' },
        after: { name: 'Member Renamed', dateFormat: 'dmy' },
      },
    });
  });

  it("logs a switch of the interface language, the member's own per workspace", async () => {
    const server = app.getHttpServer();
    await as(request(server).put(`/workspaces/${owner.workspaceId}/locale`))
      .send({ locale: 'de' })
      .expect(200);
    // The same language again is no change.
    await as(request(server).put(`/workspaces/${owner.workspaceId}/locale`))
      .send({ locale: 'de' })
      .expect(200);

    const member = (await events()).filter(event => event.entity_type === 'workspace_member');
    expect(member).toHaveLength(1);
    expect(member[0].diff).toMatchObject({ after: { locale: 'de' } });
  });
});
