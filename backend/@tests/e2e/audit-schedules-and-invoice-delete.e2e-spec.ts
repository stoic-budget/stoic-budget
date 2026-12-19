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
 * Report schedules and a deleted invoice leave a usable trace in the audit log (#1391):
 * a schedule made, paused, resumed or deleted, and which invoice a delete removed.
 */
describe('Audit log of report schedules and invoice deletes (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  const email = `audit-schedules-${Date.now()}@example.com`;
  let owner: E2eAccount;

  const send = (method: 'post' | 'patch' | 'delete', url: string, body?: object) =>
    request(app.getHttpServer())
      [method](url)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('x-workspace-id', owner.workspaceId)
      .send(body);
  const events = (sql: string, params: unknown[] = []): Promise<Array<Record<string, any>>> =>
    dataSource.query(`SELECT * FROM audit_events WHERE workspace_id = $1 AND ${sql}`, [
      owner.workspaceId,
      ...params,
    ]);
  /** The interceptor writes without holding the answer back. */
  const eventually = async (sql: string, params: unknown[] = []) => {
    for (let attempt = 0; attempt < 40; attempt++) {
      const rows = await events(sql, params);
      if (rows.length > 0) return rows;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    return [];
  };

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

  it('logs a report schedule made, paused, resumed and deleted, without the recipients', async () => {
    const made = (
      await send('post', '/reports/schedules', {
        templateId: 'pnl',
        format: 'pdf',
        cadence: 'daily',
        recipients: ['member-1@example.com', 'member-2@example.com'],
      }).expect(201)
    ).body;
    await send('patch', `/reports/schedules/${made.id}`, { isActive: false }).expect(200);
    await send('patch', `/reports/schedules/${made.id}`, { isActive: true }).expect(200);
    await send('delete', `/reports/schedules/${made.id}`).expect(200);

    const rows = await events("meta->>'reportSchedule' IS NOT NULL ORDER BY created_at");
    expect(rows.map(row => row.meta.reportSchedule)).toEqual([
      'created',
      'paused',
      'resumed',
      'deleted',
    ]);
    for (const row of rows) {
      expect(row).toMatchObject({ entity_type: 'workspace', entity_id: owner.workspaceId });
      expect(row.meta).toMatchObject({ id: made.id, templateId: 'pnl', recipientCount: 2 });
      expect(JSON.stringify(row)).not.toContain('member-1@example.com');
    }
  });

  it('names the invoice a delete removed, and does not offer an undo it cannot do', async () => {
    const clientId = (
      await send('post', '/clients', {
        name: 'ACME Store',
        email: 'billing@example.com',
        currency: 'USD',
      }).expect(201)
    ).body.id;
    const invoiceId = (
      await send('post', '/invoices', {
        clientId,
        issueDate: '2026-01-05',
        dueDate: '2026-02-04',
        currency: 'USD',
        lineItems: [{ description: 'Monthly retainer', quantity: 1, unitPrice: 500 }],
      }).expect(201)
    ).body.id;
    await send('delete', `/invoices/${invoiceId}`).expect(200);

    const [event] = await eventually("action = 'delete' AND entity_type = 'invoice' AND entity_id = $2", [
      invoiceId,
    ]);
    expect(event.is_undoable).toBe(false);
    expect(event.diff.before).toMatchObject({ id: invoiceId, clientId, currency: 'USD' });
    expect(event.diff.before).not.toHaveProperty('shareToken');
    expect(event.diff.before).not.toHaveProperty('lineItems');
  });
});
