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

  it('the picker scores the row of the amount still due, ahead of rows nearer the total', async () => {
    const nearTotal = Array.from({ length: 12 }, (_, index) => ({
      id: `near-${index}`,
      amount: TOTAL - 5 - index,
    }));
    const service = serviceWith([...nearTotal, { id: 'due-row', amount: DUE }]);
    const picked = await service.candidates(invoiceReceipt(DUE), null);
    expect(picked[0]?.candidate.id).toBe('due-row');
    expect(picked[0]?.score).toBeGreaterThan(0);
  });
});

describe('ReceiptMatchService.candidates for a receipt the amount does not match (#1795)', () => {
  const RECEIPT_TOTAL = 30;
  const SHOP = 'ACME Store London';

  type Row = {
    id: string;
    amount: number;
    currency: string;
    name: string;
    type?: string;
    day?: string;
    privateOf?: string;
  };

  function pickerWith(rows: Row[]) {
    const query: Record<string, unknown> = {};
    for (const name of ['leftJoin', 'where', 'andWhere']) {
      query[name] = vi.fn().mockReturnValue(query);
    }
    query.getMany = vi.fn().mockResolvedValue(
      rows.map(row => ({
        id: row.id,
        amount: row.amount,
        currency: row.currency,
        transactionDate: new Date(row.day ?? '2026-11-22'),
        counterpartyName: row.name,
        vendorNormalized: null,
        transactionType: row.type ?? 'expense',
        isPrivate: Boolean(row.privateOf),
        ownerMemberId: row.privateOf ?? null,
      })),
    );
    const transactions = { createQueryBuilder: vi.fn().mockReturnValue(query) };
    return new ReceiptMatchService(transactions as never, {} as never);
  }

  const receipt = {
    id: 'receipt-1',
    workspaceId: 'workspace-1',
    statementId: null,
    parsedData: {
      amount: RECEIPT_TOTAL,
      currency: 'GBP',
      date: '2026-11-22',
      vendor: SHOP,
      transactionType: 'expense',
    },
  } as unknown as Receipt;

  // A busy week: more rows near the receipt's figure (none within the matcher's 1%) than the picker shows.
  const busyWeek: Row[] = Array.from({ length: 12 }, (_, index) => ({
    id: `other-${index}`,
    amount: RECEIPT_TOTAL + (index % 2 === 0 ? 1 : -1) * (1 + index * 0.25),
    currency: index % 3 === 0 ? 'USD' : 'GBP',
    name: `Example Cafe ${index}`,
  }));

  it('offers the same payee charged in another currency first, even in a busy week', async () => {
    const usdRow = { id: 'shop-usd', amount: 38.1, currency: 'USD', name: SHOP };
    const picked = await pickerWith([...busyWeek, usdRow]).candidates(receipt, null);
    expect(picked[0]?.candidate.id).toBe(usdRow.id);
  });

  it('offers the same payee with a tip added ahead of other payees', async () => {
    const tipRow = { id: 'shop-tip', amount: RECEIPT_TOTAL + 6, currency: 'GBP', name: SHOP };
    const picked = await pickerWith([...busyWeek, tipRow]).candidates(receipt, null);
    expect(picked[0]?.candidate.id).toBe(tipRow.id);
  });

  it('never offers money coming in for an expense receipt', async () => {
    const refund = { id: 'shop-refund', amount: 38.1, currency: 'USD', name: SHOP, type: 'income' };
    const picked = await pickerWith([refund]).candidates(receipt, null);
    expect(picked.map(entry => entry.candidate.id)).not.toContain(refund.id);
  });

  it("keeps the shop's row in another currency in reach when its descriptor is unlike the vendor", async () => {
    // Ten rows in the receipt's currency fill the list; the bank's text shares no word with the shop.
    const sameCurrencyWeek: Row[] = Array.from({ length: 10 }, (_, index) => ({
      id: `gbp-${index}`,
      amount: 12 + index * 7,
      currency: 'GBP',
      name: `Example Cafe ${index}`,
      day: `2026-11-${String(16 + index).padStart(2, '0')}`,
    }));
    const descriptorRow = { id: 'shop-usd', amount: 38.1, currency: 'USD', name: 'ACM*LDN 0042' };
    const picked = await pickerWith([...sameCurrencyWeek, descriptorRow]).candidates(receipt, null);
    expect(picked).toHaveLength(10);
    expect(picked.map(entry => entry.candidate.id)).toContain(descriptorRow.id);
  });

  it("keeps the shop's row on the receipt day when more rows in another currency are near", async () => {
    // Nine rows in the receipt's currency and four in another: the shop's own is on the receipt day.
    const gbpWeek: Row[] = Array.from({ length: 9 }, (_, index) => ({
      id: `gbp-${index}`,
      amount: 12 + index * 7,
      currency: 'GBP',
      name: `Example Cafe ${index}`,
      day: `2026-11-${String(16 + index).padStart(2, '0')}`,
    }));
    const shopRow = { id: 'shop-usd', amount: 38.1, currency: 'USD', name: 'ACM*LDN 0042' };
    const laterUsd: Row[] = ['Sample Taxi', 'Demo Parking', 'Test Kiosk'].map((name, index) => ({
      id: `usd-${index}`,
      amount: 11 + index,
      currency: 'USD',
      name,
      day: `2026-11-${23 + index}`,
    }));
    const picked = await pickerWith([...gbpWeek, shopRow, ...laterUsd]).candidates(receipt, null);
    const ids = picked.map(entry => entry.candidate.id);
    expect(ids).toHaveLength(10);
    expect(ids).toContain(shopRow.id);
    // The places in another currency go to the nearest dates; the receipt's currency makes room.
    expect(ids.filter(id => id.startsWith('gbp-'))).toHaveLength(7);
    expect(ids).toEqual(expect.arrayContaining([shopRow.id, 'usd-0', 'usd-1']));
  });

  it("always carries the stored suggestion's rows, even a prepaid invoice's payment weeks back", async () => {
    const early = { id: 'early-row', amount: RECEIPT_TOTAL, currency: 'GBP', name: SHOP, day: '2026-11-02' };
    const farOther = { id: 'far-row', amount: RECEIPT_TOTAL, currency: 'GBP', name: SHOP, day: '2026-11-03' };
    const prepaid = {
      ...receipt,
      parsedData: { ...receipt.parsedData, einvoice: { amountDue: 0 } },
      metadata: { transactionMatch: { transactionIds: [early.id], kind: 'single' } },
    } as unknown as Receipt;
    const ids = (await pickerWith([...busyWeek, early, farOther]).candidates(prepaid, null)).map(
      entry => entry.candidate.id,
    );
    expect(ids).toContain(early.id);
    // Only the suggestion reaches past the week the picker covers.
    expect(ids).not.toContain(farOther.id);
  });

  it("leaves out another member's private row: an approve would refuse it", async () => {
    const own = { id: 'own', amount: 38.1, currency: 'USD', name: SHOP, privateOf: 'member-1' };
    const theirs = { id: 'theirs', amount: 38.1, currency: 'USD', name: SHOP, privateOf: 'member-2' };
    const picked = await pickerWith([own, theirs]).candidates(receipt, 'member-1');
    expect(picked.map(entry => entry.candidate.id)).toEqual([own.id]);
  });
});
