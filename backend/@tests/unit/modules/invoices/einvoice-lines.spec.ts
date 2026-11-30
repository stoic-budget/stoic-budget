import { creditedRuns } from '@/modules/invoices/einvoice-lines';

describe('creditedRuns', () => {
  const first = { id: 'invoice-1', invoiceNumber: 'INV-1' };
  const tenth = { id: 'invoice-10', invoiceNumber: 'INV-10' };
  const line = (description: string) => ({ description });

  it("splits a credit note's lines by the invoice their description names", () => {
    const lines = [line('INV-1: Wireless Buds'), line('INV-1: Cable'), line('INV-10: Wireless Buds')];

    expect(creditedRuns(lines, [first, tenth])).toEqual([2, 1]);
  });

  it('keeps lines that name no credited invoice together', () => {
    expect(creditedRuns([line('Wireless Buds'), line('Cable')], [first])).toEqual([2]);
    expect(creditedRuns([], [first])).toEqual([]);
  });
});
