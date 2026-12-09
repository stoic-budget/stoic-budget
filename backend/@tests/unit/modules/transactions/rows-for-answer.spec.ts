import { describe, expect, it, vi } from 'vitest';
import { rowForAnswer, rowsForAnswer } from '../../../../src/modules/transactions/helpers/rows-for-answer';

const rates = (own: string | null) => ({ workspaceCurrency: vi.fn().mockResolvedValue(own) }) as never;
const row = (currency: string | null, over: Record<string, unknown> = {}) =>
  ({ id: 't', workspaceId: 'ws', currency, isPrivate: false, ownerMemberId: null, ...over }) as never;

describe('rowsForAnswer', () => {
  it('fills an empty or blank currency with the workspace’s and keeps any stated code', async () => {
    const rows = await rowsForAnswer(rates('GBP'), [row(''), row('  '), row('usdt'), row('EUR')], null);

    expect(rows.map(r => r.currency)).toEqual(['GBP', 'GBP', 'usdt', 'EUR']);
  });

  it('asks nothing for an empty list', async () => {
    const lookup = rates('GBP');

    expect(await rowsForAnswer(lookup, [], null)).toEqual([]);
    expect((lookup as never as { workspaceCurrency: ReturnType<typeof vi.fn> }).workspaceCurrency).not.toHaveBeenCalled();
  });

  it('falls back to the installation default when the workspace has none', async () => {
    const [only] = await rowsForAnswer(rates(null), [row('')], null);

    expect(only.currency).toMatch(/^[A-Z]{3}$/);
  });

  it('shows the owner their own private row and another member a placeholder', async () => {
    const mine = () => row('', { isPrivate: true, ownerMemberId: 'me', counterpartyName: 'ACME Store' });

    const own = await rowForAnswer(rates('GBP'), Promise.resolve(mine()), 'me');
    const other = await rowForAnswer(rates('GBP'), Promise.resolve(mine()), 'someone-else');

    expect(own.currency).toBe('GBP');
    expect((own as unknown as { counterpartyName: string }).counterpartyName).toBe('ACME Store');
    expect((other as unknown as { counterpartyName: string }).counterpartyName).not.toBe('ACME Store');
  });
});
