import { DocumentClassifierService } from '@/modules/parsing/services/document-classifier.service';
import { OcrService } from '@/modules/parsing/services/ocr.service';
import { TransactionTypeDetectorService } from '@/modules/parsing/services/transaction-type-detector.service';
import { UniversalAmountParser } from '@/modules/parsing/services/universal-amount-parser.service';
import { UniversalExtractorService } from '@/modules/parsing/services/universal-extractor.service';

const amounts = new UniversalAmountParser();
const scan = new UniversalExtractorService(
  amounts,
  new TransactionTypeDetectorService(),
  new DocumentClassifierService(),
  new OcrService(),
);
const scanned = (...lines: string[]) => scan.extractFromText(['ACME Store', ...lines].join('\n'));

describe('a receipt currency read from its text', () => {
  it.each(['ACME Store Section R\nTotal 45.00', 'Aisle R\n45.00'])(
    'is not the rand because a lone R stands in "%s"',
    text => {
      expect(amounts.detectCurrencyFromContext(text)).toBeNull();
    },
  );

  it.each(['Total R 45.00', 'Total 45,00 R'])('is the rand beside a figure: "%s"', text => {
    expect(amounts.detectCurrencyFromContext(text)).toBe('ZAR');
  });

  it.each([
    ['Total: KWD 12.345', 'KWD', 12.345],
    ['Total 0.125 BHD', 'BHD', 0.125],
    ['Total: KWD 1,234.500', 'KWD', 1234.5],
  ])('reads %s in its own decimals', async (line, currency, totalAmount) => {
    await expect(scanned(line)).resolves.toMatchObject({ currency, totalAmount });
  });
});

describe('a lone R that is not a rand sign', () => {
  it.each(['Tyre 205/55 R16  Total 89.00', 'Photo Print 4R  Total 12.00', 'Tyre 205/55 R16   89.00'])('reads %s', text => {
    expect(amounts.detectCurrencyFromContext(text)).not.toBe('ZAR');
  });

  it.each(['Total R 1 250.00', 'Total R45,90', 'Total 45.90 R'])('still reads %s as rand', text => {
    expect(amounts.detectCurrencyFromContext(text)).toBe('ZAR');
  });
});

describe('a rand figure glued to its sign', () => {
  it.each(['Total R7 822.73', 'Total R1,250.00', 'Total R1250.00'])('reads %s', text => {
    expect(amounts.detectCurrencyFromContext(text)).toBe('ZAR');
  });
});
