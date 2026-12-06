import { fitToTarget } from '@/modules/invoices/credit-note-lines';
import { priceLines, totalsOf } from '@/modules/invoices/invoice-pricing';

const line = (unitPrice: number, adjustmentPercent: number | null = null) =>
  ({ description: 'ACME line', quantity: 1, unitPrice, taxRateId: null, adjustmentPercent }) as never;

describe('fitToTarget', () => {
  it('never credits above the target when the dearest line is given away', async () => {
    const lines = [line(0.5), line(100, -100)];

    await fitToTarget({} as never, lines, false, 0.4);

    expect(totalsOf(await priceLines({} as never, lines, false)).total).toBe(0.4);
    expect(lines[1]).toMatchObject({ unitPrice: 100 });
  });
});
