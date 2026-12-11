import { insertInChunks } from '@/modules/backups/backup-restore-insert';

// Postgres takes at most 65,535 bound values in one statement, and TypeORM binds
// one per column of every row.
const POSTGRES_BIND_LIMIT = 65_535;
const COLUMNS = 82;
const ROWS = 2_000;

describe('insertInChunks', () => {
  const insert = vi.fn().mockResolvedValue(undefined);
  const manager = { getRepository: vi.fn(() => ({ insert })) };
  const metadata = { target: class Row {}, columns: new Array(COLUMNS), foreignKeys: [] };
  const rows = Array.from({ length: ROWS }, (_, index) => ({ id: `row-${index}` }));

  it('keeps every statement under the bind limit and inserts each row once, in order', async () => {
    await insertInChunks(manager as any, metadata as any, rows);

    const chunks = insert.mock.calls.map(([chunk]) => chunk as typeof rows);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length * COLUMNS).toBeLessThanOrEqual(POSTGRES_BIND_LIMIT);
    }
    expect(chunks.flat()).toEqual(rows);
    expect(manager.getRepository).toHaveBeenCalledWith(metadata.target);
  });

  it('inserts nothing for an empty table', async () => {
    insert.mockClear();

    await insertInChunks(manager as any, metadata as any, []);

    expect(insert).not.toHaveBeenCalled();
  });
});
