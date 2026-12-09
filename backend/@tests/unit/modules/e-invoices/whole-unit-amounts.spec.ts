import { parseEInvoiceXml } from '@/modules/e-invoices/einvoice-reader';
import { writePeppolUbl } from '@/modules/e-invoices/peppol-ubl-writer';
import { writeXRechnung, type XRechnungInput } from '@/modules/e-invoices/xrechnung-writer';

const yen = (overrides: Partial<XRechnungInput> = {}): XRechnungInput => ({
  number: 'INV-2026-0001',
  issueDate: '2026-10-11',
  dueDate: '2026-10-25',
  deliveryDate: '2026-10-10',
  currency: 'JPY',
  buyerReference: 'PO-4711',
  note: null,
  seller: {
    name: 'Example Design GmbH',
    street: 'Hauptstrasse 1',
    postalCode: '10115',
    city: 'Berlin',
    countryCode: 'DE',
    vatId: 'DE123456789',
    peppolId: '9930:DE123456789',
    email: 'billing@example.com',
    taxNumber: null,
    registrationId: null,
    contactName: 'Member One',
    phone: '+49 30 1234567',
    iban: 'DE02120300000000202051',
    bic: null,
  },
  buyer: {
    name: 'Example Buyer AG',
    street: 'Marktplatz 5',
    postalCode: '80331',
    city: 'Muenchen',
    countryCode: 'DE',
    vatId: 'DE987654321',
    peppolId: '9930:DE987654321',
    email: 'buyer@example.com',
  },
  lines: [
    {
      name: 'ACME Store - Wireless Buds',
      quantity: 2,
      unitCode: 'C62',
      net: 1000,
      category: 'S',
      rate: 10,
      exemptionReason: null,
    },
  ],
  ...overrides,
});

const amounts = (xml: string) =>
  [...xml.matchAll(/<(?:ram|cbc):\w*Amount[^>]*>([^<]*)</g)].map(match => match[1]);

describe('a document priced in whole units writes whole-unit amounts', () => {
  // EN 16931 BR-DEC-xx allow AT MOST two decimals, so "1100" is as valid as "1100.00".
  it('writes a yen XRechnung without decimals and reads back the same', () => {
    const xml = writeXRechnung(yen({ amountDecimals: 0 }));

    expect(xml).toContain('<ram:GrandTotalAmount>1100</ram:GrandTotalAmount>');
    expect(xml).toContain('<ram:TaxTotalAmount currencyID="JPY">100</ram:TaxTotalAmount>');
    expect(amounts(xml).every(value => !value.includes('.'))).toBe(true);
    expect(parseEInvoiceXml(xml)).toMatchObject({ netTotal: 1000, taxTotal: 100, payable: 1100 });
  });

  it('writes a yen Peppol UBL without decimals and reads back the same', () => {
    const xml = writePeppolUbl(yen({ amountDecimals: 0 }));

    expect(xml).toContain('<cbc:PayableAmount currencyID="JPY">1100</cbc:PayableAmount>');
    expect(amounts(xml).every(value => !value.includes('.'))).toBe(true);
    expect(parseEInvoiceXml(xml)).toMatchObject({ netTotal: 1000, taxTotal: 100, payable: 1100 });
  });

  it('keeps two decimals for an older yen document and for any other currency', () => {
    expect(writeXRechnung(yen())).toContain('<ram:GrandTotalAmount>1100.00</ram:GrandTotalAmount>');
    expect(writePeppolUbl(yen({ currency: 'EUR' }))).toContain(
      '<cbc:PayableAmount currencyID="EUR">1100.00</cbc:PayableAmount>',
    );
  });

  it('never drops a cent: an amount that is not whole units keeps both decimals', () => {
    const xml = writeXRechnung(
      yen({
        amountDecimals: 0,
        lines: [{ ...yen().lines[0], quantity: 1, net: 1000.5 }],
      }),
    );

    expect(xml).toContain('<ram:LineTotalAmount>1000.50</ram:LineTotalAmount>');
  });
});
