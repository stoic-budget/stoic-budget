import type { Mock } from 'vitest';
import { flowsSql } from '@/common/utils/counted-transactions.util';
import { SmbService } from '../../../../src/modules/smb/smb.service';

function queryBuilder() {
  const qb: Record<string, Mock> = {};
  for (const method of ['leftJoin', 'select', 'where', 'andWhere']) {
    qb[method] = vi.fn(() => qb);
  }
  qb.getRawMany = vi.fn(async () => []);
  return qb;
}

describe('SmbService bank rows', () => {
  it('reconciles bills against confirmed bank rows only', async () => {
    const qb = queryBuilder();
    const transactionRepository = { createQueryBuilder: vi.fn(() => qb) };
    const service = new SmbService(
      {} as never,
      transactionRepository as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    // The rows the reconciliation and ageing views match bills against.
    await (service as unknown as { bankRows(id: string): Promise<unknown[]> }).bankRows('ws-1');

    expect(qb.andWhere).toHaveBeenCalledWith(flowsSql('t'));
  });
});

describe('SmbService invoice reminder', () => {
  const invoice = {
    id: 'inv-1',
    invoiceNumber: 'INV-1',
    status: 'sent',
    total: '1000.00',
    currency: 'EUR',
    dueDate: '2026-01-01',
    clientId: 'client-1',
    payableId: 'payable-1',
  };
  const remind = async (receivable: object) => {
    const mailer = { isConfigured: vi.fn(async () => true), send: vi.fn(async () => true) };
    const service = new SmbService(
      { findOne: vi.fn(async () => receivable) } as never,
      {} as never,
      { findOne: vi.fn(async () => ({ ...invoice })), update: vi.fn(async () => ({ affected: 1 })) } as never,
      { findOne: vi.fn(async () => ({ name: 'ACME Store', email: 'billing@example.com' })) } as never,
      {} as never,
      {} as never,
      mailer as never,
      {} as never,
      { createEvent: vi.fn(async () => undefined) } as never,
    );
    const result = await service.sendInvoiceReminder('ws-1', { name: 'Member One', locale: 'en' } as never, 'inv-1');
    return { result, mail: mailer.send.mock.calls[0]?.[0] as { subject: string; text: string } | undefined };
  };

  it("keeps the invoice's total and says what is still open of it", async () => {
    const { mail } = await remind({ status: 'partially_paid', amount: '1000.00', paidAmount: '900.00' });

    expect(mail?.subject).toContain('1000.00 EUR');
    expect(mail?.text).toContain('Of this, 100.00 EUR is still open.');
  });

  it('refuses a reminder for a paid invoice, whatever its stored status says', async () => {
    await expect(remind({ status: 'paid', amount: '1000.00', paidAmount: '1000.00' })).rejects.toThrow();
  });
});

describe('SmbService open items', () => {
  it('keeps a partly paid bill open, at what is left of it', async () => {
    const find = vi.fn(async () => [
      {
        id: 'bill-1',
        direction: 'payable',
        vendor: 'ACME Store',
        amount: '1000.00',
        paidAmount: '400.00',
        currency: 'EUR',
        dueDate: '2026-11-01',
        createdAt: new Date('2026-10-01T00:00:00Z'),
        status: 'partially_paid',
      },
    ]);
    const service = new SmbService(
      { find } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const { items } = await (
      service as unknown as {
        openItems(id: string, currency: string): Promise<{ items: Array<{ amount: number }> }>;
      }
    ).openItems('ws-1', 'EUR');

    const where = (find.mock.calls[0] as unknown as [{ where: { status: { value: string[] } } }])[0]
      .where;
    expect(where.status.value).toContain('partially_paid');
    expect(items).toEqual([expect.objectContaining({ id: 'bill-1', amount: 600, amountInWorkspace: 600 })]);
  });
});

describe('SmbService ageing without a rate', () => {
  it('names the currency behind the dashes in both answers', async () => {
    const bill = (id: string, currency: string) => ({
      id,
      direction: 'payable',
      vendor: 'ACME Store',
      amount: '100',
      paidAmount: '0',
      currency,
      dueDate: '2026-01-01',
      createdAt: new Date('2026-01-01T00:00:00Z'),
      status: 'to_pay',
    });
    const service = new SmbService(
      {
        find: vi.fn(async () => [bill('p1', 'EUR'), bill('p2', 'ZZQ')]),
        query: vi.fn(async () => []),
      } as never,
      { createQueryBuilder: () => queryBuilder() } as never,
      {} as never,
      {} as never,
      { findOne: vi.fn(async () => ({ currency: 'EUR' })) } as never,
      {} as never,
      {} as never,
      { getRateQuote: vi.fn(async () => null) } as never,
      {} as never,
    );

    const ageing = await service.getAgeing('ws-1');
    const reconciliation = await service.getReconciliation('ws-1');

    expect(ageing.ageing[0].total).toBeNull();
    expect(ageing.missingRates).toEqual(['ZZQ']);
    expect(reconciliation.missingRates).toEqual(['ZZQ']);
  });
});

describe('SmbService ageing with a converted bill', () => {
  const bill = (id: string, currency: string, amount: string) => ({
    id,
    direction: 'receivable',
    vendor: 'Member One',
    amount,
    paidAmount: '0',
    currency,
    dueDate: '2026-01-01',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    status: 'to_pay',
  });
  const serviceWith = (workspaceCurrency: string, bills: unknown[], getRateQuote: Mock) =>
    new SmbService(
      // `query` reads the refused matches.
      { find: vi.fn(async () => bills), query: vi.fn(async () => []) } as never,
      { createQueryBuilder: () => queryBuilder() } as never,
      {} as never,
      {} as never,
      { findOne: vi.fn(async () => ({ currency: workspaceCurrency })) } as never,
      {} as never,
      {} as never,
      { getRateQuote } as never,
      {} as never,
    );

  it('names the rate it used and that rate\'s day, which may be months old, in both answers', async () => {
    // The latest rate on or before today: a hand-entered one from June.
    const quote = { rate: 1.2, rateDate: '2026-06-28', stale: true };
    const getRateQuote = vi.fn(async () => quote);
    const service = serviceWith('EUR', [bill('p1', 'EUR', '128.62'), bill('p2', 'GBP', '500')], getRateQuote);

    const ageing = await service.getAgeing('ws-1');
    const reconciliation = await service.getReconciliation('ws-1');

    expect(ageing.ageing[1].total).toBeCloseTo(128.62 + 500 * quote.rate);
    const expected = [{ currency: 'GBP', rate: quote.rate, rateDate: quote.rateDate }];
    expect(ageing.convertedRates).toEqual(expected);
    expect(reconciliation.convertedRates).toEqual(expected);
    expect(getRateQuote).toHaveBeenCalledWith('GBP', 'EUR', undefined, { workspaceId: 'ws-1' });
  });

  it('reads NIS as the ILS it is, so a NIS bill in an ILS workspace is not converted', async () => {
    const getRateQuote = vi.fn(async () => null);
    const service = serviceWith('ILS', [bill('p1', 'NIS', '300')], getRateQuote);

    const ageing = await service.getAgeing('ws-1');

    expect(ageing.ageing[1].total).toBe(300);
    expect(ageing.convertedRates).toEqual([]);
    expect(ageing.missingRates).toEqual([]);
    expect(getRateQuote).not.toHaveBeenCalled();
  });
});

describe('SmbService reconciliation after "not this payment"', () => {
  it('never proposes a bank row the person refused for that bill (#2032)', async () => {
    const billId = 'bill-1';
    const vendor = 'ACME Store';
    const row = (id: string, date: string, counterpartyName: string) => ({
      id,
      type: 'expense',
      currency: 'EUR',
      debit: '120.00',
      credit: null,
      date,
      counterpartyName,
      paymentPurpose: null,
    });
    const qb = queryBuilder();
    // The refused row would win: the vendor's name and the due day itself.
    qb.getRawMany = vi.fn(async () => [
      row('t-refused', '2026-12-10', vendor),
      row('t-other', '2026-12-20', 'Card payment'),
    ]);
    const query = vi.fn(async () => [{ payable_id: billId, transaction_id: 't-refused' }]);
    const service = new SmbService(
      {
        find: vi.fn(async () => [
          {
            id: billId,
            direction: 'payable',
            vendor,
            amount: '120.00',
            paidAmount: '0',
            currency: 'EUR',
            dueDate: '2026-12-10',
            createdAt: new Date('2026-12-01T00:00:00Z'),
            status: 'to_pay',
          },
        ]),
        query,
      } as never,
      { createQueryBuilder: () => qb } as never,
      {} as never,
      {} as never,
      { findOne: vi.fn(async () => ({ currency: 'EUR' })) } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const reconciliation = await service.getReconciliation('ws-1');

    expect(reconciliation.matches).toEqual([
      expect.objectContaining({ itemId: billId, transactionId: 't-other' }),
    ]);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('workspace_id'), ['ws-1']);
  });
});
