import * as xlsx from 'xlsx';
import { exportBalanceAsExcel, formatAmount } from '../../../../src/modules/balance/balance-export';

const node = (name: string, amount: number) => ({
  id: name,
  name,
  amount,
  children: [],
  isEditable: false,
});

describe('an exported balance amount', () => {
  it('prints the digits of its own currency', () => {
    expect(formatAmount(12.345, 'EUR')).toBe('12.35 EUR');
    expect(formatAmount(12.3456, 'KWD')).toBe('12.346 KWD');
    expect(formatAmount(1234.5, 'JPY')).toBe('1235 JPY');
  });

  it('keeps the third digit of a dinar in the spreadsheet as the PDF prints it', async () => {
    const data = {
      currency: 'KWD',
      missingRates: [],
      assets: { total: 12.3456, sections: [node('Cash', 12.3456)] },
      liabilities: { total: 0, sections: [] },
      difference: 12.3456,
      isBalanced: false,
    };
    const book = xlsx.read(await exportBalanceAsExcel(data as never, 'en'));
    const rows = xlsx.utils.sheet_to_json<unknown[]>(book.Sheets[book.SheetNames[0]], { header: 1 });

    expect(JSON.stringify(rows)).toContain('12.346');
    expect(JSON.stringify(rows)).not.toContain('12.35');
  });

  it('prints whole yen in the spreadsheet as the PDF does', async () => {
    const data = {
      currency: 'JPY',
      missingRates: [],
      assets: { total: 1234.5, sections: [node('Cash', 1234.5)] },
      liabilities: { total: 0, sections: [] },
      difference: 1234.5,
      isBalanced: false,
    };
    const book = xlsx.read(await exportBalanceAsExcel(data as never, 'en'));
    const rows = xlsx.utils.sheet_to_json<unknown[]>(book.Sheets[book.SheetNames[0]], { header: 1 });

    expect(JSON.stringify(rows)).toContain('1235');
    expect(JSON.stringify(rows)).not.toContain('1234.5');
  });
});
