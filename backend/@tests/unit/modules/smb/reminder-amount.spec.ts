import type { Repository } from 'typeorm';
import type { Invoice } from '../../../../src/entities/invoice.entity';
import { type Payable, PayableStatus } from '../../../../src/entities/payable.entity';
import { amountToRemind, openSentence } from '../../../../src/modules/smb/reminder-amount';

const payables = (row: Partial<Payable> | null) =>
  ({ findOne: vi.fn(async () => row) }) as unknown as Repository<Payable>;
const invoice = { total: 1200, payableId: 'p-1' } as Invoice;

describe('amountToRemind', () => {
  it('asks for what is left of a partly paid invoice', async () => {
    const owed = payables({ status: PayableStatus.TO_PAY, amount: 1200, paidAmount: 500 });

    expect(await amountToRemind(owed, invoice, 'ws-1')).toBe(700);
  });

  it('asks for nothing once the receivable is paid', async () => {
    const owed = payables({ status: PayableStatus.PAID, amount: 1200, paidAmount: 1200 });

    expect(await amountToRemind(owed, invoice, 'ws-1')).toBeNull();
  });

  it('asks for the total of an invoice without a receivable', async () => {
    expect(await amountToRemind(payables(null), { total: 300, payableId: null } as Invoice, 'ws-1')).toBe(300);
  });
});

describe('a reminder in a three-decimal currency', () => {
  const kwd = { total: 10, currency: 'KWD', payableId: 'p-1' } as Invoice;

  it('asks for what is left in fils', async () => {
    const owed = payables({ status: PayableStatus.TO_PAY, amount: 10, paidAmount: 8.765, currency: 'KWD' });

    expect(await amountToRemind(owed, kwd, 'ws-1')).toBe(1.235);
  });

  it('prints three digits', () => {
    expect(openSentence('en', 1.235, kwd)).toBe(' Of this, 1.235 KWD is still open.');
    expect(openSentence('en', 1.2, { total: 10, currency: 'EUR' } as Invoice)).toBe(
      ' Of this, 1.20 EUR is still open.',
    );
  });
});
