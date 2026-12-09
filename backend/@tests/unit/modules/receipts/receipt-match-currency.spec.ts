import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Receipt } from '@/entities/receipt.entity';
import { resetWorkspaceZoneCache } from '@/common/utils/workspace-time-zone.util';
import { ReceiptMatchService } from '@/modules/receipts/services/receipt-match.service';

const OWN = 'GBP';

function serviceWith(rowCurrencies: string[]) {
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
  const workspaces = { findOne: vi.fn().mockResolvedValue({ currency: OWN }) };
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
    const service = serviceWith(['', 'USDT', 'eur']);

    const candidates = await service.candidates(receipt, null);

    expect(candidates.map(entry => entry.candidate.currency).sort()).toEqual(
      [OWN, 'EUR', 'USDT'].sort(),
    );
  });
});
