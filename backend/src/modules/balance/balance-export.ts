import * as xlsx from 'xlsx';
import { formatDecimal, roundToCurrency } from '../../common/utils/money.util';
import type { BalanceAccountNode, BalanceSheetResponse } from '../../contracts';
import { loadPdfMake } from '../reports/report-document.util';

/** The balance sheet as a spreadsheet or a PDF, two columns side by side. */

/** In the currency's own digits: fils for a dinar, whole yen. */
export function formatAmount(value: number, currency: string): string {
  return `${formatDecimal(value, currency)} ${currency}`;
}

function getExportLabels(locale?: string): Record<string, string> {
  const resolvedLocale = locale === 'en' || locale === 'kk' || locale === 'ru' ? locale : 'en';
  const labels = {
    ru: {
      balanceAsOf: 'Баланс на',
      assets: 'Активы',
      liabilities: 'Пассивы',
      total: 'Итого',
      difference: 'Разница',
      balanced: 'Сходится',
      yes: 'Да',
      no: 'Нет',
      notBalanced: 'не сходится',
      noRate: 'Нет курса, суммы неизвестны',
    },
    en: {
      balanceAsOf: 'Balance sheet as of',
      assets: 'Assets',
      liabilities: 'Liabilities',
      total: 'Total',
      difference: 'Difference',
      balanced: 'Balanced',
      yes: 'Yes',
      no: 'No',
      notBalanced: 'not balanced',
      noRate: 'No exchange rate, figures unknown',
    },
    kk: {
      balanceAsOf: 'Баланс',
      assets: 'Активтер',
      liabilities: 'Пассивтер',
      total: 'Барлығы',
      difference: 'Айырма',
      balanced: 'Сәйкес',
      yes: 'Иә',
      no: 'Жоқ',
      notBalanced: 'сәйкес емес',
      noRate: 'Бағам жоқ, сомалар белгісіз',
    },
  };

  return labels[resolvedLocale];
}

function flattenForExport(
  accounts: BalanceAccountNode[],
  currency: string,
  unrated: boolean,
  level = 0,
): Array<{ label: string; amount: number | null }> {
  const rows: Array<{ label: string; amount: number | null }> = [];

  for (const account of accounts) {
    rows.push({
      label: `${'  '.repeat(level)}${account.name}`,
      // As on screen: with a rate missing, a computed line was added up without those rows.
      // A typed line is one value, so only a 0 may stand for one that could not be converted.
      amount:
        unrated && (!account.isEditable || account.amount === 0)
          ? null
          : roundToCurrency(account.amount, currency),
    });

    if (account.children.length > 0) {
      rows.push(...flattenForExport(account.children, currency, unrated, level + 1));
    }
  }

  return rows;
}

const lineText = (amount: number | null, currency: string): string =>
  amount === null ? '—' : formatAmount(amount, currency);

const lineCell = (amount: number | null, currency: string): number | string =>
  amount === null ? '—' : roundToCurrency(amount, currency);

/** The currencies to rate, said above the figures. */
const noRateLine = (data: BalanceSheetResponse, labels: Record<string, string>): string | null =>
  data.missingRates.length ? `${labels.noRate}: ${data.missingRates.join(', ')}` : null;

/** A total the sheet withheld for want of an exchange rate is a dash, never a partial sum. */
const totalText = (total: number | null, currency: string): string =>
  total === null ? '—' : formatAmount(total, currency);

export async function exportBalanceAsExcel(
  data: BalanceSheetResponse,
  locale?: string,
): Promise<Buffer> {
  const labels = getExportLabels(locale);
  const unrated = data.missingRates.length > 0;
  const leftRows = flattenForExport(data.assets.sections, data.currency, unrated);
  const rightRows = flattenForExport(data.liabilities.sections, data.currency, unrated);
  const maxRows = Math.max(leftRows.length, rightRows.length);

  const rows: Array<Array<string | number>> = [
    [`${labels.balanceAsOf} ${data.date}`, '', '', ''],
    [noRateLine(data, labels) ?? '', '', '', ''],
    [
      `${labels.assets} (${totalText(data.assets.total, data.currency)})`,
      '',
      `${labels.liabilities} (${totalText(data.liabilities.total, data.currency)})`,
      '',
    ],
    ['', '', '', ''],
  ];

  for (let i = 0; i < maxRows; i++) {
    const left = leftRows[i];
    const right = rightRows[i];
    rows.push([
      left?.label || '',
      left ? lineCell(left.amount, data.currency) : '',
      right?.label || '',
      right ? lineCell(right.amount, data.currency) : '',
    ]);
  }

  rows.push(['', '', '', '']);
  rows.push([
    labels.total,
    data.assets.total === null ? '—' : roundToCurrency(data.assets.total, data.currency),
    labels.total,
    data.liabilities.total === null ? '—' : roundToCurrency(data.liabilities.total, data.currency),
  ]);
  rows.push([
    labels.difference,
    data.difference === null ? '—' : roundToCurrency(data.difference, data.currency),
    labels.balanced,
    data.difference === null ? '—' : data.isBalanced ? labels.yes : labels.no,
  ]);

  const worksheet = xlsx.utils.aoa_to_sheet(rows);
  worksheet['!cols'] = [{ wch: 46 }, { wch: 16 }, { wch: 46 }, { wch: 16 }];

  const workbook = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(workbook, worksheet, 'Balance');

  return xlsx.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

/**
 * Rendered with pdfmake rather than pdf-lib: pdf-lib's standard fonts are
 * WinAnsi-encoded and throw on Cyrillic, which broke every ru/kk export.
 * pdfmake's bundled Roboto covers those alphabets and paginates on its own,
 * so long sheets are no longer silently cut off at one page.
 */
export async function exportBalanceAsPdf(
  data: BalanceSheetResponse,
  locale?: string,
): Promise<Buffer> {
  const labels = getExportLabels(locale);
  const unrated = data.missingRates.length > 0;
  const leftRows = flattenForExport(data.assets.sections, data.currency, unrated);
  const rightRows = flattenForExport(data.liabilities.sections, data.currency, unrated);
  const maxRows = Math.max(leftRows.length, rightRows.length);

  const body: unknown[][] = [
    [
      { text: labels.assets, style: 'th' },
      { text: totalText(data.assets.total, data.currency), style: 'thAmount' },
      { text: labels.liabilities, style: 'th' },
      { text: totalText(data.liabilities.total, data.currency), style: 'thAmount' },
    ],
  ];

  for (let i = 0; i < maxRows; i++) {
    const left = leftRows[i];
    const right = rightRows[i];
    body.push([
      { text: left?.label ?? '' },
      { text: left ? lineText(left.amount, data.currency) : '', alignment: 'right' },
      { text: right?.label ?? '' },
      { text: right ? lineText(right.amount, data.currency) : '', alignment: 'right' },
    ]);
  }

  const pdfMake = await loadPdfMake();
  const docDefinition = {
    pageSize: 'A4',
    pageOrientation: 'landscape',
    pageMargins: [40, 40, 40, 40],
    content: [
      { text: `${labels.balanceAsOf} ${data.date}`, style: 'title' },
      ...(noRateLine(data, labels)
        ? [{ text: noRateLine(data, labels), margin: [0, 0, 0, 10] }]
        : []),
      {
        table: { headerRows: 1, widths: ['*', 'auto', '*', 'auto'], body },
        layout: 'lightHorizontalLines',
      },
      {
        text: `${labels.difference}: ${totalText(data.difference, data.currency)} (${
          data.difference === null ? '—' : data.isBalanced ? labels.balanced : labels.notBalanced
        })`,
        color: data.difference === null ? '#555555' : data.isBalanced ? '#1f8033' : '#b33333',
        bold: true,
        margin: [0, 16, 0, 0],
      },
    ],
    styles: {
      title: { bold: true, fontSize: 16, margin: [0, 0, 0, 14] },
      th: { bold: true, fontSize: 11 },
      thAmount: { bold: true, fontSize: 11, alignment: 'right' },
    },
    defaultStyle: { font: 'Roboto', fontSize: 9 },
  };

  return new Promise<Buffer>(resolve => {
    pdfMake.createPdf(docDefinition).getBuffer((buffer: Uint8Array) => {
      resolve(Buffer.from(buffer));
    });
  });
}
