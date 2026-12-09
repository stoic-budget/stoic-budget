import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Receipt } from '@/entities/receipt.entity';
import { resetWorkspaceZoneCache } from '@/common/utils/workspace-time-zone.util';
import { ReceiptMatchService } from '@/modules/receipts/services/receipt-match.service';

const OWN = 'GBP';

function serviceWith(rowCurrencies: string[], workspaceRead = vi.fn().mockResolvedValue({ currency: OWN })) {
  const query: Record<string, unknown> = {};
  for (const name of ['leftJoin', 'where', 'andWhere']) {
    query[name] = vi.fn().mockReturnValue(query);
  }
  query.getMany = vi.fn().mockResolvedValue(
    rowCurrencies.map((currency, index) => ({
      id: `row-${index}`,
      amount: 20,
      transactionDate: new Date('2026-11-03'),
      currency,
      counterpartyName: 'ACME Store',
      vendorNormalized: null,
      transactionType: 'expense',
    })),
  );
  const workspaces = { findOne: workspaceRead };
  const transactions = {
    createQueryBuilder: vi.fn().mockReturnValue(query),
    manager: { getRepository: () => workspaces },
  };
  return new ReceiptMatchService(transactions as never, {} as never);
}

const receipt = {
  id: 'receipt-1',
  workspaceId: 'workspace-1',
  statementId: null,
  parsedData: { amount: 20, currency: '', date: '2026-11-02', vendor: 'ACME Store' },
} as unknown as Receipt;

describe('the receipt picker answers a currency for every row', () => {
  beforeEach(() => resetWorkspaceZoneCache());

  it('names the workspace currency for a row with none and keeps a stated code', async () => {
    const service = serviceWith(['', ' usdt', 'eur']);

    const candidates = await service.candidates(receipt, null);

    expect(candidates.map(entry => entry.candidate.currency).sort()).toEqual(
      [OWN, 'eur', ' usdt'].sort(),
    );
  });
});

describe('the stored suggestion reads the workspace currency strictly', () => {
  beforeEach(() => resetWorkspaceZoneCache());

  const unreadable = () => vi.fn().mockRejectedValue(new Error('connection lost'));
  const sameDayReceipt = () =>
    ({
      ...receipt,
      parsedData: { ...receipt.parsedData, currency: 'USD' },
      metadata: {},
    }) as unknown as Receipt;

  it('stores no match when the workspace cannot be read, never the installation default', async () => {
    const previous = process.env.DEFAULT_CURRENCY;
    process.env.DEFAULT_CURRENCY = 'USD';
    try {
      const target = sameDayReceipt();
      const match = await serviceWith([''], unreadable()).suggest(target);

      expect(match).toBeNull();
      expect(target.metadata).toMatchObject({ transactionMatch: null });
    } finally {
      if (previous === undefined) delete process.env.DEFAULT_CURRENCY;
      else process.env.DEFAULT_CURRENCY = previous;
    }
  });

  it('still lets the picker fall to the default when the workspace cannot be read', async () => {
    const candidates = await serviceWith([''], unreadable()).candidates(receipt, null);

    expect(candidates).toHaveLength(1);
    expect(candidates[0].candidate.currency).not.toBe('');
  });

  it('matches a row with no currency to a receipt in the workspace currency', async () => {
    const target = { ...sameDayReceipt(), parsedData: { ...receipt.parsedData, currency: OWN } };
    const match = await serviceWith(['']).suggest(target as unknown as Receipt);

    expect(match).not.toBeNull();
  });
});
