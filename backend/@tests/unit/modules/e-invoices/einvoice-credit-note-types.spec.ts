import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEInvoiceXml } from '@/modules/e-invoices/einvoice-reader';

const FIXTURES = join(__dirname, '../../../fixtures/e-invoices/xrechnung');
const typed = (file: string, tag: string, code: string) => {
  const xml = readFileSync(join(FIXTURES, file), 'utf8');
  return parseEInvoiceXml(xml.replace(`<${tag}>380</${tag}>`, `<${tag}>${code}</${tag}>`));
};

/** A credit note read as a bill books money received as money owed. */
describe('credit note type codes', () => {
  it.each(['381', '396', '532', '81', '83'])('knows %s in CII and UBL', code => {
    expect(typed('01.01a-INVOICE_uncefact.xml', 'ram:TypeCode', code)?.isCreditNote).toBe(true);
    const ubl = typed('01.01a-INVOICE_ubl.xml', 'cbc:InvoiceTypeCode', code);
    expect(ubl).toMatchObject({ isCreditNote: true, typeCode: code });
    expect(ubl?.lines.length).toBeGreaterThan(0);
  });

  it.each(['380', '384', '389', '261'])('keeps %s an invoice', code => {
    expect(typed('01.01a-INVOICE_uncefact.xml', 'ram:TypeCode', code)?.isCreditNote).toBe(false);
    expect(typed('01.01a-INVOICE_ubl.xml', 'cbc:InvoiceTypeCode', code)?.isCreditNote).toBe(false);
  });
});
