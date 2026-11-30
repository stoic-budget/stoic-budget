import type { QueryRunner } from 'typeorm';
import { LedgerDirtyOnTransferPair1789541150000 } from '../../../src/migrations/1789541150000-LedgerDirtyOnTransferPair';

const run = async (direction: 'up' | 'down'): Promise<string> => {
  const sql: string[] = [];
  const queryRunner = { query: vi.fn(async (statement: string) => sql.push(statement)) };
  await new LedgerDirtyOnTransferPair1789541150000()[direction](
    queryRunner as unknown as QueryRunner,
  );
  return sql.join('\n');
};

describe('LedgerDirtyOnTransferPair migration', () => {
  it('re-queues a row for the ledger when it is paired, unlinked or its pair kind changes', async () => {
    const up = await run('up');
    expect(up).toContain('CREATE OR REPLACE FUNCTION "ledger_mark_transaction_dirty"()');
    expect(up).toContain('NEW."is_pending", NEW."transfer_pair_id", NEW."transfer_pair_kind")');
    expect(up).toContain('OLD."is_pending", OLD."transfer_pair_id", OLD."transfer_pair_kind")');
  });

  it('keeps every fact the previous function watched', async () => {
    const up = await run('up');
    for (const column of ['is_duplicate', 'category_id', 'statement_id', 'is_verified', 'is_pending']) {
      expect(up).toContain(`NEW."${column}"`);
      expect(up).toContain(`OLD."${column}"`);
    }
  });

  it('queues the transfer legs already booked, and no other pair kind', async () => {
    const up = await run('up');
    expect(up).toContain(`coalesce("transfer_pair_kind", 'transfer') = 'transfer'`);
    expect(up).toContain('AND NOT "ledger_dirty"');
  });

  it('restores the previous function on the way down', async () => {
    const down = await run('down');
    expect(down).toContain('NEW."is_verified", NEW."is_pending")');
    expect(down).not.toContain('transfer_pair');
  });
});
