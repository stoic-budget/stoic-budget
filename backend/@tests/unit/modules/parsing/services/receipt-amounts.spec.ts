import { readTaxFigure } from '@/common/utils/receipt-figures.util';
import { DocumentClassifierService } from '@/modules/parsing/services/document-classifier.service';
import { OcrService } from '@/modules/parsing/services/ocr.service';
import { TransactionTypeDetectorService } from '@/modules/parsing/services/transaction-type-detector.service';
import { UniversalAmountParser } from '@/modules/parsing/services/universal-amount-parser.service';
import { UniversalExtractorService } from '@/modules/parsing/services/universal-extractor.service';
import { EmailReceiptParserService } from '@/modules/receipts/services/email-receipt-parser.service';

const scan = new UniversalExtractorService(
  new UniversalAmountParser(),
  new TransactionTypeDetectorService(),
  new DocumentClassifierService(),
  new OcrService(),
);
const mail = new EmailReceiptParserService(new UniversalAmountParser());
const receipt = (...lines: string[]) => ['ACME Store', ...lines].join('\n');
const scanned = (...lines: string[]) => scan.extractFromText(receipt(...lines));
const mailed = (...lines: string[]) => (mail as any).extractAmountWithCurrency(receipt(...lines));

describe('receipt totals as printed', () => {
  it.each([
    ['Total: $1234.56', 1234.56],
    ['Total: $1500.00', 1500],
    ['Total 1234.56 EUR', 1234.56],
    ['Total: 12500 KZT', 12500],
    ['Total CHF 1’234.50', 1234.5],
    ["Total CHF 1'234.50", 1234.5],
    ['Total: ₹1,23,456.00', 123456],
    ['Total: -1,234.50 €', 1234.5],
  ])('reads %s', async (line, amount) => {
    expect((await scanned(line)).totalAmount).toBe(amount);
  });

  it('reads an ungrouped e-mail total in full', async () => {
    expect((await mailed('Total: $1500.00')).amount).toBe(1500);
  });

  it.each(['Total tax: $8.00', 'Total savings $12.00', 'Total VAT $8.00'])(
    'does not take "%s" for the total',
    async line => {
      expect((await scanned('Total: $100.00', line)).totalAmount).toBe(100);
    },
  );

  it('knows a Cyrillic total line in an e-mail', async () => {
    expect(
      (await mailed('Итого: 500.00 KZT', 'Бонусы: 900.00 KZT'))
        .amount,
    ).toBe(500);
  });
});

describe('receipt tax and subtotal as printed', () => {
  const taxLines: Array<[string, number]> = [
    ['Tax: 12,50', 12.5],
    ['VAT: 4,20', 4.2],
    ['Tax: 1,234.50', 1234.5],
    ['VAT 20% $4.00', 4],
    ['VAT 20%: 4.00', 4],
    ['Tax: $8.00', 8],
  ];

  it.each(taxLines)('reads %s on a scan', async (line, tax) => {
    expect((await scanned(line, 'Total: 9999.00')).tax).toBe(tax);
  });

  it.each(taxLines)('reads %s in an e-mail', (line, tax) => {
    expect(readTaxFigure(receipt(line))).toBe(tax);
  });

  it.each(['Syntax 5', 'VAT 20%'])('finds no tax amount in "%s" on a scan', async line => {
    expect((await scanned(line, 'Total: 100.00')).tax).toBeUndefined();
  });

  it.each(['Syntax 5', 'VAT 20%'])('finds no tax amount in "%s" in an e-mail', line => {
    expect(readTaxFigure(receipt(line))).toBeUndefined();
  });

  it.each([
    ['Subtotal 10,00 \u20AC', 10],
    ['Subtotal: 1,234.50', 1234.5],
    ['Subtotal: 1.234,50', 1234.5],
  ])('reads %s', async (line, subtotal) => {
    expect((await scanned(line, 'Total: 9999.00')).subtotal).toBe(subtotal);
  });
});

// Green before the fix and after it.
describe('receipt readings that must not move', () => {
  it('keeps the total of a line that includes VAT', async () => {
    expect((await scanned('Net: 90.00', 'Total incl. VAT: 108.00')).totalAmount).toBe(108);
  });

  it('does not take an order number or a date on a total line for the total', async () => {
    expect((await scanned('Total for order 4815162342: 25.00')).totalAmount).toBe(25);
    expect((await scanned('Total on 12.03.2026: 25.00')).totalAmount).toBe(25);
    expect((await scanned('Order total #48151623', 'Total: $25.00')).totalAmount).toBe(25);
  });

  it('leaves a lone thousands comma as it was read (a decision item)', async () => {
    expect((await scanned('Total: $1,500')).totalAmount).toBe(1.5);
  });
});
