import type { Receipt } from '@/entities/receipt.entity';
import { ReceiptMatchService } from '@/modules/receipts/services/receipt-match.service';

const TOTAL = 119;
const DUE = 69;

function serviceWith(rows: Array<{ id: string; amount: number }>) {
  const query: Record<string, unknown> = {};
  for (const name of ['leftJoin', 'where', 'andWhere']) {
    query[name] = vi.fn().mockReturnValue(query);
  }
  query.getMany = vi.fn().mockResolvedValue(
    rows.map(row => ({
      ...row,
      transactionDate: new Date('2026-11-03'),
      currency: 'EUR',
      counterpartyName: 'ACME Supplies GmbH',
      vendorNormalized: null,
      transactionType: 'expense',
    })),
  );
  const transactions = { createQueryBuilder: vi.fn().mockReturnValue(query) };
  return new ReceiptMatchService(transactions as never, {} as never);
}

function invoiceReceipt(amountDue: number): Receipt {
  return {
    id: 'receipt-1',
    workspaceId: 'workspace-1',
    statementId: null,
    parsedData: {
      amount: TOTAL,
      currency: 'EUR',
      date: '2026-11-02',
      vendor: 'ACME Supplies GmbH',
      transactionType: 'expense',
      einvoice: { amountDue, prepaid: TOTAL - amountDue },
    },
  } as unknown as Receipt;
}

describe('ReceiptMatchService.suggest for a prepaid e-invoice', () => {
  it('matches the bank row of the total first', async () => {
    const service = serviceWith([
      { id: 'total-row', amount: TOTAL },
      { id: 'due-row', amount: DUE },
    ]);
    const match = await service.suggest(invoiceReceipt(DUE));
    expect(match?.transactionIds).toEqual(['total-row']);
  });

  it('falls back to the amount still due of a partly prepaid invoice', async () => {
    const service = serviceWith([{ id: 'due-row', amount: DUE }]);
    const match = await service.suggest(invoiceReceipt(DUE));
    expect(match?.transactionIds).toEqual(['due-row']);
  });

  it('a fully prepaid invoice matches only its total', async () => {
    const service = serviceWith([{ id: 'zero-row', amount: 0 }]);
    expect(await service.suggest(invoiceReceipt(0))).toBeNull();
  });
});
