/**
 * A delivery whose outcome can never be saved stays `processing` and is taken
 * again once its lock is stale. Those takes must count, or it is sent for good.
 * Real Postgres: the claim is one SQL statement. A temporary table stands in
 * for webhook_deliveries, so no schema is needed.
 */
import { Client } from 'pg';
import { WebhookProcessorService } from '../../src/modules/webhooks/services/webhook-processor.service';

const BASE_URL =
  process.env.DATABASE_URL || 'postgresql://finflow:finflow@localhost:5434/finflow';

describe('claiming a delivery whose lock went stale (real Postgres)', () => {
  const client = new Client({ connectionString: BASE_URL });

  beforeAll(async () => {
    await client.connect();
    await client.query(`CREATE TEMP TABLE webhook_deliveries (
      id text PRIMARY KEY, status text, attempt_count int, max_attempts int,
      next_attempt_at timestamp, locked_at timestamp, locked_by text, created_at timestamp DEFAULT now())`);
  });
  afterAll(() => client.end());

  it('counts each take of a stale lock and gives up at the cap', async () => {
    await client.query(
      `INSERT INTO webhook_deliveries (id, status, attempt_count, max_attempts) VALUES ('d1', 'pending', 0, 3)`,
    );
    const claimed: string[] = [];
    const repository = {
      // TypeORM answers an UPDATE as [rows, count].
      query: async (sql: string, params: unknown[]) => {
        const result = await client.query(sql, params);
        return [result.rows, result.rowCount];
      },
      find: async () => [],
    };
    const processor = new WebhookProcessorService(repository as never, {} as never, {} as never);
    const take = async () => {
      const result = await client.query(
        `SELECT status, attempt_count FROM webhook_deliveries WHERE id = 'd1'`,
      );
      await (processor as any).claimBatch();
      const after = await client.query(
        `SELECT status, locked_at > now() - interval '1 minute' AS fresh, attempt_count FROM webhook_deliveries WHERE id = 'd1'`,
      );
      if (after.rows[0].status === 'processing' && after.rows[0].fresh) claimed.push('d1');
      // The save after sending fails: only the lock ages.
      await client.query(`UPDATE webhook_deliveries SET locked_at = now() - interval '1 hour' WHERE status = 'processing'`);
      return { before: result.rows[0], after: after.rows[0] };
    };

    for (let index = 0; index < 6; index += 1) await take();

    expect(claimed).toHaveLength(3);
    const row = await client.query(`SELECT status, locked_at, attempt_count FROM webhook_deliveries`);
    expect(row.rows[0]).toEqual({ status: 'exhausted', locked_at: null, attempt_count: 3 });
  });
});
