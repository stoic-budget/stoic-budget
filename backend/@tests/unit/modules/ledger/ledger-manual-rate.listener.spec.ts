import { LedgerManualRateListener } from '@/modules/ledger/ledger-manual-rate.listener';

describe('ledger after a manual rate', () => {
  it('lets openings and rows that waited for a rate be booked now, not after the retry pause', async () => {
    const query = vi.fn(async (_sql: string, _params: unknown[]) => []);
    const enqueue = vi.fn(async () => undefined);
    const listener = new LedgerManualRateListener({ query } as never, { enqueue } as never);

    await listener.retry({ workspaceId: 'ws-1' });

    const statements = query.mock.calls.map(([sql]) => sql).join('\n');
    expect(statements).toContain(`"ledger_openings_attempted_at" = 'epoch'`);
    expect(statements).toContain('FX_RATE_MISSING');
    expect(query.mock.calls.every(([, params]) => params[0] === 'ws-1')).toBe(true);
    expect(enqueue).toHaveBeenCalledWith('ws-1');
  });
});
