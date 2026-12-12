import { LedgerSyncQueue } from '@/modules/ledger/queue/ledger-sync.queue';

const WORKSPACE_ID = 'ws-1';
const JOB_ID = `sync-${WORKSPACE_ID}`;

describe('LedgerSyncQueue', () => {
  const queue = { add: vi.fn(), getJobState: vi.fn(), remove: vi.fn() };
  const ledgerQueue = new LedgerSyncQueue(queue as any);

  beforeEach(() => {
    queue.add.mockResolvedValue(undefined);
    queue.remove.mockResolvedValue(1);
  });

  // BullMQ ignores an add whose id it already holds, in any state: after three
  // failed attempts the kept job would block every later sync of the workspace.
  it.each(['failed', 'completed'])('clears a %s job before queueing the workspace again', async state => {
    queue.getJobState.mockResolvedValue(state);

    await ledgerQueue.enqueue(WORKSPACE_ID);

    expect(queue.remove).toHaveBeenCalledWith(JOB_ID);
    expect(queue.add).toHaveBeenCalledWith(
      'sync',
      { workspaceId: WORKSPACE_ID },
      expect.objectContaining({ jobId: JOB_ID }),
    );
    expect(queue.remove.mock.invocationCallOrder[0]).toBeLessThan(
      queue.add.mock.invocationCallOrder[0],
    );
  });

  it.each(['waiting', 'active', 'delayed', 'unknown'])('leaves a %s job alone', async state => {
    queue.getJobState.mockResolvedValue(state);

    await ledgerQueue.enqueue(WORKSPACE_ID);

    expect(queue.remove).not.toHaveBeenCalled();
    expect(queue.add).toHaveBeenCalledTimes(1);
  });

  it('does not throw when Redis is down', async () => {
    queue.getJobState.mockRejectedValue(new Error('connection refused'));

    await expect(ledgerQueue.enqueue(WORKSPACE_ID)).resolves.toBeUndefined();
  });
});
