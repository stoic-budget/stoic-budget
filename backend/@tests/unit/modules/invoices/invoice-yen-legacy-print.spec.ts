import { parsePdf } from '@/common/utils/pdf-text.util';
import type { Client } from '@/entities/client.entity';
import type { Invoice } from '@/entities/invoice.entity';
import type { WorkspaceBusinessProfile } from '@/entities/workspace-business-profile.entity';
import { buildInvoicePdf } from '@/modules/invoices/invoice-document';

/** An invoice of an older pricing version prints in two decimals whatever its currency (#1216). */
describe('a yen invoice issued before whole-yen pricing prints as it did', () => {
  vi.setConfig({ testTimeout: 60_000 });

  it.each([1, 2])('version %i prints two decimals', async pricingVersion => {
    const pdf = await buildInvoicePdf({
      invoice: {
        id: 'invoice-1',
        invoiceNumber: 'INV-7',
        issueDate: '2026-03-01',
        dueDate: '2026-03-15',
        currency: 'JPY',
        pricingVersion,
        pricesIncludeTax: false,
        subtotal: 1475.47,
        taxTotal: 138,
        total: 1613.47,
        notes: null,
      } as unknown as Invoice,
      client: { id: 'c-1', name: 'Member One Ltd', locale: 'en' } as Client,
      profile: { workspaceId: 'ws-1', legalName: 'ACME Studio' } as WorkspaceBusinessProfile,
      lines: [
        {
          description: 'Design work',
          quantity: 3,
          unitPrice: 333.33,
          taxRatePercent: 10,
          taxRateName: 'Reduced',
          isReverseCharge: false,
          netAmount: 999.99,
          taxAmount: 100,
          grossAmount: 1099.99,
        },
      ],
      logo: null,
    });
    const text = String((await parsePdf(pdf)).text).replace(/\s+/g, ' ');

    expect(text).toContain('1475.47 JPY');
    expect(text).toContain('1613.47 JPY');
    expect(text).toContain('333.33 JPY');
  });
});
