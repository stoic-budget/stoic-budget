import * as xlsx from 'xlsx';
import { exportBalanceAsExcel } from '../../../../src/modules/balance/balance-export';

const line = (name: string, amount: number | null, isEditable: boolean, children: unknown[] = []) => ({
  name,
  amount,
  isEditable,
  children,
});

// With a rate missing the sheet answers null for the line and every section over it.
const sheet = (missingRates: string[]) => ({
  date: '2026-01-31',
  currency: 'EUR',
  assets: {
    total: missingRates.length ? null : 70,
    sections: [
      line('Current assets', missingRates.length ? null : 70, false, [
        line('Cash', missingRates.length ? null : 50, false),
        line('Deposit', 20, true),
        line('Foreign deposit', missingRates.length ? null : 0, true),
      ]),
    ],
  },
  liabilities: { total: missingRates.length ? null : 0, sections: [] },
  difference: missingRates.length ? null : 70,
  isBalanced: true,
  missingRates,
});

async function rowsOf(missingRates: string[]) {
  const book = xlsx.read(await exportBalanceAsExcel(sheet(missingRates) as never, 'en'));
  return xlsx.utils.sheet_to_json<unknown[]>(book.Sheets.Balance, { header: 1 });
}

describe('balance sheet export — a currency without a rate', () => {
  it('prints computed lines and unconverted typed lines as dashes and names the currency', async () => {
    const rows = await rowsOf(['XYZ']);
    const amountOf = (label: string) => rows.find(row => String(row[0]).trim() === label)?.[1];

    expect(rows[1][0]).toBe('No exchange rate, figures unknown: XYZ');
    expect(amountOf('Current assets')).toBe('—');
    expect(amountOf('Cash')).toBe('—');
    expect(amountOf('Foreign deposit')).toBe('—');
    expect(amountOf('Deposit')).toBe(20);
  });

  it('prints every line when all rates are known', async () => {
    const rows = await rowsOf([]);
    const amountOf = (label: string) => rows.find(row => String(row[0]).trim() === label)?.[1];

    expect(amountOf('Current assets')).toBe(70);
    expect(amountOf('Foreign deposit')).toBe(0);
  });
});
