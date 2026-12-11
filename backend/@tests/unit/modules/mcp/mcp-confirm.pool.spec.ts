import { McpConfirmService } from '@/modules/mcp/confirm/mcp-confirm.service';

/** A connection pool of `size`, shared by the lock and by the work done under it. */
function pool(size: number) {
  let free = size;
  const waiting: Array<() => void> = [];
  const acquire = () =>
    free > 0 ? Promise.resolve(void free--) : new Promise<void>(resolve => waiting.push(resolve));
  const release = () => {
    const next = waiting.shift();
    if (next) next();
    else free++;
  };
  return { acquire, release };
}

/** Postgres advisory locks: one holder per key, the others wait on their connection. */
function advisoryLocks() {
  const queues = new Map<string, Promise<void>>();
  const unlock = new Map<string, () => void>();
  return {
    async lock(key: string) {
      const before = queues.get(key) ?? Promise.resolve();
      let done!: () => void;
      queues.set(key, new Promise<void>(resolve => (done = resolve)));
      await before;
      unlock.set(key, done);
    },
    unlock: (key: string) => unlock.get(key)?.(),
  };
}

describe('McpConfirmService: confirms and the connection pool', () => {
  it('finishes more simultaneous confirms than the pool has connections', async () => {
    const connections = pool(3);
    const locks = advisoryLocks();
    const dataSource = {
      createQueryRunner: () => ({
        connect: connections.acquire,
        release: async () => connections.release(),
        query: async (sql: string, [key]: string[]) =>
          sql.includes('unlock') ? locks.unlock(key) : locks.lock(key),
      }),
    };
    const service = new McpConfirmService({} as never, {} as never, dataSource as never);
    const work = async () => {
      await connections.acquire();
      connections.release();
      return 'done';
    };

    const answers = await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        (service as any).oneAtATime(`workspace-${index % 2}`, work),
      ),
    );

    expect(answers).toEqual(Array(10).fill('done'));
  });
});
