import * as fs from 'fs';
import * as xlsx from 'xlsx';
import { neutralizeSpreadsheetFormulaCell } from '../../../common/utils/spreadsheet-formula.util';
import type { CustomReport } from '../interfaces/custom-report.interface';
import type { DailyReport } from '../interfaces/daily-report.interface';
import type { MonthlyReport } from '../interfaces/monthly-report.interface';
import { renderReportLabels } from '../report-export.translations';
import { fillLabel, renderTemplateLabels } from '../report-template.translations';

interface CustomReportExportRow {
  group: string;
  date: string | null;
  counterparty: string;
  amount: number | string;
  category: string;
  branch: string;
  wallet: string;
}

/** Names the currencies the dashes in the file wait for; null when every row had a rate. */
function rateNote(
  report: DailyReport | MonthlyReport | CustomReport,
  locale: string | undefined,
): string | null {
  if (!report.missingRates?.length) return null;
  return fillLabel(renderTemplateLabels(locale).missingRateNote, {
    currencies: report.missingRates.join(', '),
    currency: report.currency,
  });
}

export async function exportToExcel(
  reportData: DailyReport | MonthlyReport | CustomReport,
  filePath: string,
  locale?: string,
): Promise<void> {
  const workbook = xlsx.utils.book_new();

  const L = renderReportLabels(locale);
  const note = rateNote(reportData, locale);
  const sheet = (rows: unknown[][]) => xlsx.utils.aoa_to_sheet(note ? [...rows, [note]] : rows);

  if ('date' in reportData) {
    // Daily report
    const dailyData = reportData as DailyReport;
    const ws = sheet([
      [L.type, L.amount, L.count],
      [L.income, dailyData.income.totalAmount ?? '—', dailyData.income.transactionCount],
      [L.expense, dailyData.expense.totalAmount ?? '—', dailyData.expense.transactionCount],
      [L.difference, dailyData.summary.difference ?? '—'],
    ]);
    xlsx.utils.book_append_sheet(workbook, ws, L.sheetReport);
  } else if ('month' in reportData) {
    // Monthly report
    const monthlyData = reportData as MonthlyReport;
    const ws = sheet([
      [L.date, L.income, L.expense],
      ...monthlyData.dailyTrends.map(trend => [trend.date, trend.income, trend.expense]),
    ]);
    xlsx.utils.book_append_sheet(workbook, ws, L.sheetTrends);
  } else {
    // Custom report
    const customData = reportData as CustomReport;
    const rows: CustomReportExportRow[] = [];
    customData.groups.forEach(group => {
      group.transactions.forEach(t => {
        rows.push({
          group: group.label,
          date: t.date,
          counterparty: t.counterparty,
          amount: t.amount ?? '—',
          category: t.category || '',
          branch: t.branch || '',
          wallet: t.wallet || '',
        });
      });
    });
    const ws = sheet([
      [L.group, L.date, L.counterparty, L.amount, L.category, L.branch, L.wallet],
      ...rows.map(r => [r.group, r.date, r.counterparty, r.amount, r.category, r.branch, r.wallet]),
    ]);
    xlsx.utils.book_append_sheet(workbook, ws, L.sheetReport);
  }

  xlsx.writeFile(workbook, filePath);
}

/**
 * One CSV line: a cell holding a comma, quote or line break is quoted, so no
 * column shifts. A text cell that starts like a formula (=, +, -, @) is opened
 * as text; numbers are left alone so a signed amount keeps its sign.
 */
function csvLine(cells: ReadonlyArray<string | number | null | undefined>): string {
  const quoted = cells.map(cell => {
    const text = String(neutralizeSpreadsheetFormulaCell(cell ?? ''));
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  });
  return `${quoted.join(',')}\n`;
}

export async function exportToCSV(
  reportData: DailyReport | MonthlyReport | CustomReport,
  filePath: string,
  locale?: string,
): Promise<void> {
  let csvContent = '';
  const L = renderReportLabels(locale);

  if ('date' in reportData) {
    // Daily report
    const dailyData = reportData as DailyReport;
    csvContent = `${L.type},${L.amount},${L.count}\n`;
    csvContent += `${L.income},${dailyData.income.totalAmount ?? '—'},${dailyData.income.transactionCount}\n`;
    csvContent += `${L.expense},${dailyData.expense.totalAmount ?? '—'},${dailyData.expense.transactionCount}\n`;
    csvContent += `${L.difference},${dailyData.summary.difference ?? '—'},\n`;
  } else if ('month' in reportData) {
    // Monthly report
    const monthlyData = reportData as MonthlyReport;
    csvContent = `${L.date},${L.income},${L.expense}\n`;
    monthlyData.dailyTrends.forEach(trend => {
      csvContent += `${trend.date},${trend.income},${trend.expense}\n`;
    });
  } else {
    // Custom report
    const customData = reportData as CustomReport;
    csvContent = csvLine([
      L.group,
      L.date,
      L.counterparty,
      L.amount,
      L.category,
      L.branch,
      L.wallet,
    ]);
    customData.groups.forEach(group => {
      group.transactions.forEach(t => {
        csvContent += csvLine([
          group.label,
          t.date,
          t.counterparty,
          t.amount ?? '—',
          t.category || '',
          t.branch || '',
          t.wallet || '',
        ]);
      });
    });
  }

  const note = rateNote(reportData, locale);
  if (note) csvContent += `"${note.replace(/"/g, '""')}"\n`;

  // The BOM tells Excel the file is UTF-8, so translated headers and names read right.
  fs.writeFileSync(filePath, `\uFEFF${csvContent}`, 'utf-8');
}
