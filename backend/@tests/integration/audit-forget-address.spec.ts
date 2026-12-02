/**
 * Integration test — a forgotten account's address leaves `audit_events` (#1213), against a real Postgres.
 * Runs in a scratch database created next to DATABASE_URL and dropped afterwards, so the real
 * table is never touched. Only the columns the redaction touches are created; the index
 * migration is run for real.
 */
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

import { AuditEventsAddressIndexes1796230000713 } from '../../src/migrations/1796230000713-AuditEventsAddressIndexes';
import { redactAuditAddress } from '../../src/modules/users/services/redact-audit-address';

const BASE_URL = process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';
const SCRATCH_DB = `zz_audit_forget_${process.pid}`;
const ADDRESS = 'Member-1@Example.com';

function urlFor(database: string): string {
  const url = new URL(BASE_URL);
  url.pathname = `/${database}`;
  return url.toString();
}

describe('redactAuditAddress (real Postgres)', () => {
  vi.setConfig({ testTimeout: 60_000, hookTimeout: 180_000 });
  let client: Client;
  const db = { query: async (sql: string, params?: unknown[]) => (await client.query(sql, params)).rows };
  const userId = randomUUID();
  const otherId = randomUUID();
  const placeholder = `deleted:${randomUUID()}`;

  const insert = async (row: {
    id?: string;
    actorId?: string | null;
    actorLabel?: string;
    entityType?: string;
    entityId?: string;
    meta?: unknown;
    diff?: unknown;
  }) => {
    const id = row.id ?? randomUUID();
    await client.query(
      `INSERT INTO audit_events (id, actor_type, actor_id, actor_label, entity_type, entity_id, meta, diff)
       VALUES ($1, 'user', $2, $3, $4, $5, $6, $7)`,
      [
        id,
        row.actorId ?? null,
        row.actorLabel ?? 'Admin',
        row.entityType ?? 'workspace_member',
        row.entityId ?? randomUUID(),
        row.meta === undefined ? null : JSON.stringify(row.meta),
        row.diff === undefined ? null : JSON.stringify(row.diff),
      ],
    );
    return id;
  };
  const rowOf = async (id: string) =>
    (await client.query('SELECT * FROM audit_events WHERE id = $1', [id])).rows[0];

  beforeAll(async () => {
    const admin = new Client({ connectionString: urlFor('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.query(`CREATE DATABASE ${SCRATCH_DB}`);
    await admin.end();
    client = new Client({ connectionString: urlFor(SCRATCH_DB) });
    await client.connect();
    await client.query(`CREATE TABLE audit_events (
      id uuid PRIMARY KEY, actor_type varchar NOT NULL, actor_id uuid, actor_label varchar(255) NOT NULL,
      entity_type varchar NOT NULL, entity_id uuid NOT NULL, meta jsonb, diff jsonb)`);
    await new AuditEventsAddressIndexes1796230000713().up({ query: db.query } as never);
  });

  afterAll(async () => {
    await client?.end();
    const admin = new Client({ connectionString: urlFor('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    await admin.end();
  });

  it('replaces the address everywhere it is kept, and nowhere else', async () => {
    const actor = await insert({ actorId: userId, actorLabel: ADDRESS, meta: { email: 'someone-else@example.com' } });
    const selfDelete = await insert({
      actorId: userId, actorLabel: ADDRESS, entityType: 'user', entityId: userId,
      meta: { email: ADDRESS, reason: 'self-service' },
    });
    const emailChange = await insert({
      actorId: userId, entityType: 'user', entityId: userId,
      meta: { emailChange: 'confirmed', oldEmail: 'old-1@example.com', newEmail: ADDRESS },
      diff: { before: { email: 'old-1@example.com' }, after: { email: ADDRESS } },
    });
    const member = await insert({ meta: { userId, email: ADDRESS }, diff: { before: { role: 'member' }, after: { role: 'admin' } } });
    const otherAddress = await insert({ meta: { userId, email: 'old-1@example.com' } });
    const oddMetas = [
      await insert({ meta: ['x'] }),
      await insert({ meta: 'scalar' }),
      await insert({ entityType: 'user', entityId: userId, meta: ['x'] }),
      await insert({ entityType: 'user', entityId: userId, meta: { email: 12345 } }),
    ];
    const memberNoAddress = await insert({ meta: { userId, email: null } });
    const invitation = await insert({ entityType: 'workspace_member', meta: { email: ` ${ADDRESS.toLowerCase()} `, role: 'member' } });
    const patchDiff = await insert({ entityType: 'user', entityId: userId, diff: [{ op: 'replace', path: '/x', value: 1 }] });
    const unrelated = await insert({ actorId: otherId, actorLabel: 'other@example.com', meta: { userId: otherId, email: 'other@example.com' } });

    await redactAuditAddress(db, { userId, address: ADDRESS, placeholder });

    expect((await rowOf(actor)).actor_label).toBe(placeholder);
    // What the person did to someone else keeps that other person's address.
    expect((await rowOf(actor)).meta).toEqual({ email: 'someone-else@example.com' });
    expect((await rowOf(selfDelete)).meta).toEqual({ email: placeholder, reason: 'self-service' });
    const change = await rowOf(emailChange);
    expect(change.meta).toEqual({ emailChange: 'confirmed', oldEmail: placeholder, newEmail: placeholder });
    expect(change.diff).toEqual({ before: { email: placeholder }, after: { email: placeholder } });
    const memberRow = await rowOf(member);
    expect(memberRow.meta).toEqual({ userId, email: placeholder });
    expect(memberRow.diff).toEqual({ before: { role: 'member' }, after: { role: 'admin' } });
    expect((await rowOf(otherAddress)).meta).toEqual({ userId, email: placeholder });
    // A meta that is not an object does not abort the forgetting.
    expect((await rowOf(oddMetas[0])).meta).toEqual(['x']);
    expect((await rowOf(oddMetas[1])).meta).toBe('scalar');
    expect((await rowOf(oddMetas[2])).meta).toEqual(['x']);
    expect((await rowOf(oddMetas[3])).meta).toEqual({ email: placeholder });
    expect((await rowOf(memberNoAddress)).meta).toEqual({ userId, email: null });
    expect((await rowOf(invitation)).meta).toEqual({ email: placeholder, role: 'member' });
    expect((await rowOf(patchDiff)).diff).toEqual([{ op: 'replace', path: '/x', value: 1 }]);
    const other = await rowOf(unrelated);
    expect(other.actor_label).toBe('other@example.com');
    expect(other.meta).toEqual({ userId: otherId, email: 'other@example.com' });
    const left = await client.query(`SELECT count(*)::int AS n FROM audit_events WHERE row_to_json(audit_events)::text ILIKE '%member-1@example.com%'`);
    expect(left.rows[0].n).toBe(0);
  });

  it('walks a long trail in batches and stays safe to repeat', async () => {
    const who = randomUUID();
    await client.query(
      `INSERT INTO audit_events (id, actor_type, actor_id, actor_label, entity_type, entity_id, meta)
       SELECT gen_random_uuid(), 'user', NULL, 'Admin', 'workspace_member', gen_random_uuid(),
              jsonb_build_object('userId', $1::text, 'email', 'batch-1@example.com')
         FROM generate_series(1, 2500)`,
      [who],
    );
    await redactAuditAddress(db, { userId: who, address: 'batch-1@example.com', placeholder });
    await redactAuditAddress(db, { userId: who, address: 'batch-1@example.com', placeholder });
    const rows = await client.query(`SELECT count(*)::int AS n FROM audit_events WHERE meta ->> 'email' = $1`, [placeholder]);
    expect(rows.rows[0].n).toBeGreaterThanOrEqual(2500);
    const left = await client.query(`SELECT count(*)::int AS n FROM audit_events WHERE meta ->> 'email' = 'batch-1@example.com'`);
    expect(left.rows[0].n).toBe(0);
  });

  it('the index migration reverses', async () => {
    const migration = new AuditEventsAddressIndexes1796230000713();
    await migration.down({ query: db.query } as never);
    const gone = await client.query(`SELECT 1 FROM pg_indexes WHERE indexname LIKE 'IDX_audit_events_meta_%'`);
    expect(gone.rowCount).toBe(0);
    await migration.up({ query: db.query } as never);
    const back = await client.query(`SELECT 1 FROM pg_indexes WHERE indexname LIKE 'IDX_audit_events_meta_%'`);
    expect(back.rowCount).toBe(2);
  });
});
