import { invoicePartsOf, setInvoiceDayRate } from '@/modules/payables/invoice-payment-parts';

vi.mock('@/modules/invoices/invoice-pricing', () => ({
  docDecimals: () => 2,
  priceLines: async () => [{ taxMinor: 200, notionalTaxMinor: 200, grossMinor: 1200 }],
}));

const invoice = {
  id: 'inv-1',
  payableId: 'pay-1',
  currency: 'EUR',
  pricesIncludeTax: false,
  pricingVersion: 1,
  taxTotal: '2.00',
  total: '12.00',
};

function managerOf(workspaceCurrency: string) {
  const rows: Record<string, unknown[]> = {
    PayablePayment: [{ payableId: 'pay-1', amount: '12.00', feeAmount: null, paidAt: '2026-05-02' }],
    Payable: [{ id: 'pay-1', source: 'invoice', direction: 'receivable' }],
    Invoice: [invoice],
    InvoiceLineItem: [{ taxRateId: null, sortOrder: 0 }],
    Workspace: [{ currency: workspaceCurrency }],
    TaxRate: [],
  };
  return {
    queryRunner: undefined,
    getRepository: (entity: { name: string }) => ({
      find: async () => rows[entity.name] ?? [],
      findOne: async () => (rows[entity.name] ?? [])[0] ?? null,
    }),
  };
}

describe('invoice payment on a bank row with no currency code', () => {
  it('reads the row in the workspace currency: the same as the invoice, no rate asked, none missing', async () => {
    const dayRate = vi.fn(async () => null);
    setInvoiceDayRate(dayRate);
    const row = {
      id: 'tx-1',
      workspaceId: 'ws-1',
      amount: '12.00',
      credit: '12.00',
      currency: ' ',
      transactionType: 'income',
      transactionDate: new Date('2026-05-02'),
    };

    const parts = await invoicePartsOf(managerOf('EUR') as never, row as never);

    expect(parts).not.toHaveProperty('noRate');
    expect(dayRate).not.toHaveBeenCalled();
  });
});
