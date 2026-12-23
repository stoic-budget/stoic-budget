import { APP_NAME } from '../../common/brand';
import type { TaxPackScope } from './tax-pack.service';

export function readme(input: {
  from: string;
  to: string;
  scope: TaxPackScope;
  currency: string;
  rows: number;
  documents: readonly unknown[];
  /** Documents kept out because they hold a row only another member can read. */
  leftOut: number;
  missing: string[];
}): string {
  const lines = [
    `${APP_NAME} tax pack`,
    '==============',
    '',
    `Period: ${input.from} to ${input.to}`,
    `Contents: ${input.scope === 'relevant' ? 'transactions marked as tax relevant' : 'all transactions'}`,
    `Transactions: ${input.rows}`,
    `Documents: ${input.documents.length}`,
    `Generated: ${new Date().toISOString()}`,
    '',
    'transactions.csv  every transaction, with the VAT figures the app assessed and',
    '                  the documents that belong to it',
    'summary.csv       totals per category, in the workspace currency',
    'documents/        receipts, invoices and scans, named date_counterparty_amount',
    'statements/       statement PDFs that cover more than one transaction',
    '',
    `Amounts in ${input.currency} are converted at the exchange rate of each transaction's own day.`,
    'Only transactions confirmed in Review are included; duplicates and trashed statements are not.',
    'Bank CSV/XLSX exports are not repeated here: their rows are in transactions.csv.',
  ];
  if (input.leftOut > 0) {
    lines.push('', `${input.leftOut} document(s) could not be added to this pack.`);
  }
  if (input.missing.length > 0) {
    lines.push(
      '',
      `No exchange rate was available for some rows in ${input.missing.join(', ')}; their converted amount is empty,`,
      'and so is every total in summary.csv that includes one of them.',
    );
  }
  lines.push(
    '',
    'This pack is prepared from your own records. It is not a tax return and has not been',
    'filed anywhere. Check it, or hand it to your tax adviser.',
    '',
  );
  return lines.join('\n');
}
