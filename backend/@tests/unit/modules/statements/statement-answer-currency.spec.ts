import { describe, expect, it, vi } from 'vitest';
import { resetWorkspaceZoneCache } from '../../../../src/common/utils/workspace-time-zone.util';
import { StatementsService } from '../../../../src/modules/statements/statements.service';

describe('StatementsService.findOneForAnswer', () => {
  it('answers a row with no currency in the workspace’s and keeps a stated code', async () => {
    resetWorkspaceZoneCache();
    const workspaces = { findOne: vi.fn().mockResolvedValue({ currency: 'GBP' }) };
    const statement = { transactions: [{ currency: '' }, { currency: 'USDT' }] };
    const service = Object.create(StatementsService.prototype) as StatementsService;
    Object.assign(service, {
      list: { findOne: vi.fn().mockResolvedValue(statement), withhold: vi.fn() },
      statementRepository: { manager: { getRepository: () => workspaces } },
    });

    const answered = await service.findOneForAnswer('st', 'ws');

    expect(answered.transactions.map(t => t.currency)).toEqual(['GBP', 'USDT']);
  });
});
