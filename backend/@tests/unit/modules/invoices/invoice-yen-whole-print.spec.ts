import { parsePdf } from '@/common/utils/pdf-text.util';
import type { Client } from '@/entities/client.entity';
import type { CreditNote } from '@/entities/credit-note.entity';
import type { Invoice } from '@/entities/invoice.entity';
import type { WorkspaceBusinessProfile } from '@/entities/workspace-business-profile.entity';
import { composeInvoiceEmail } from '@/modules/invoices/invoice-delivery.service';
import { buildCreditNotePdf, buildInvoicePdf } from '@/modules/invoices/invoice-document';
import { renderInvoiceLabels } from '@/modules/invoices/invoice-document.translations';

const client = { id: 'c-1', name: 'Member One Ltd', locale: 'en' } as Client;
const profile = { workspaceId: 'ws-1', legalName: 'ACME Studio' } as WorkspaceBusinessProfile;
const line = {
  description: 'Design work',
  quantity: 3,
  unitPrice: 333.33,
  taxRatePercent: 10,
  taxRateName: 'Reduced',
  isReverseCharge: false,
  netAmount: 1000,
  taxAmount: 100,
  grossAmount: 1100,
};
const document = (currency: string, pricingVersion: number) => ({
  id: 'doc-1',
  invoiceNumber: 'INV-8',
  creditNoteNumber: 'CN-8',
  issueDate: '2026-03-01',
  dueDate: '2026-03-15',
  currency,
  pricingVersion,
  pricesIncludeTax: false,
  subtotal: 1000,
  taxTotal: 100,
  total: 1100,
  notes: null,
});
const textOf = async (pdf: Buffer) => String((await parsePdf(pdf)).text).replace(/\s+/g, ' ');

describe('a new yen document prints what it counted', () => {
  vi.setConfig({ testTimeout: 60_000 });

  it.each(['JPY', 'KRW'])('the %s invoice PDF prints whole units, the unit price keeps its fraction', async code => {
    const text = await textOf(
      await buildInvoicePdf({
        invoice: document(code, 3) as unknown as Invoice,
        client,
        profile,
        lines: [line],
        logo: null,
      }),
    );
    expect(text).toContain(`1100 ${code}`);
    expect(text).toContain(`1000 ${code}`);
    expect(text).toContain(`333.33 ${code}`);
    expect(text).not.toContain(`1100.00 ${code}`);
  });

  it('the credit note PDF prints whole units too', async () => {
    const text = await textOf(
      await buildCreditNotePdf({
        creditNote: document('JPY', 3) as unknown as CreditNote,
        client,
        profile,
        lines: [line],
        creditedInvoices: ['INV-8'],
        logo: null,
      }),
    );
    expect(text).toContain('1100 JPY');
    expect(text).not.toContain('1100.00 JPY');
  });

  it('a new euro invoice still prints two decimals', async () => {
    const text = await textOf(
      await buildInvoicePdf({
        invoice: document('EUR', 3) as unknown as Invoice,
        client,
        profile,
        lines: [line],
        logo: null,
      }),
    );
    expect(text).toContain('1100.00 EUR');
  });

  it('the e-mail states the total and what is still owed in whole yen', () => {
    const invoice = { ...document('JPY', 3), amountDue: 400 } as unknown as Invoice;
    const { text } = composeInvoiceEmail(invoice, profile, renderInvoiceLabels('en'));
    expect(text).toContain('Total: 1100 JPY');
    expect(text).toContain('400 JPY');
    const old = composeInvoiceEmail(
      { ...invoice, pricingVersion: 2 } as Invoice,
      profile,
      renderInvoiceLabels('en'),
    );
    expect(old.text).toContain('Total: 1100.00 JPY');
  });
});
