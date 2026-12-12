import { buildTaxReturnPdf, type TaxReturnDocumentInput } from '@/modules/tax/tax-return-document';

const printed = vi.hoisted(() => [] as unknown[]);
vi.mock('pdfmake/build/vfs_fonts', () => ({ default: {} }));
vi.mock('pdfmake/build/pdfmake', () => ({
  default: {
    addVirtualFileSystem: () => undefined,
    setUrlAccessPolicy: () => undefined,
    createPdf: (definition: unknown) => {
      printed.push(definition);
      return { getBuffer: async () => new Uint8Array() };
    },
  },
}));

describe('buildTaxReturnPdf exchange rates', () => {
  it.each([
    [0.00192, '0.00192'],
    [1.0834, '1.0834'],
    [0.0019200184321769, '0.0019200184'],
    [0.0000001, '0.0000001'],
  ])('prints the rate %s as %s', async (exchangeRate, shown) => {
    await buildTaxReturnPdf({
      jurisdictionName: 'Germany',
      taxName: 'VAT',
      periodStart: '2026-01-01',
      periodEnd: '2026-03-31',
      status: 'draft',
      filedAt: null,
      currency: 'EUR',
      outputTax: 0,
      inputTax: 1,
      netPayable: -1,
      lines: [
        {
          transactionId: 'a',
          date: '2026-02-10',
          counterparty: 'ACME Store',
          direction: 'input',
          currency: 'HUF',
          taxAmount: 500,
          netAmount: 4500,
          exchangeRate,
          taxAmountConverted: 0.96,
        },
      ],
    } as TaxReturnDocumentInput);

    expect(JSON.stringify(printed.at(-1))).toContain(`"${shown}"`);
  });
});
