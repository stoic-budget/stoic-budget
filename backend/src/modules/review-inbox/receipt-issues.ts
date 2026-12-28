import { isStaleDateReadingNote } from '../../common/utils/document-date.util';
import type { Receipt } from '../../entities/receipt.entity';

/** What a receipt in Review still lacks or should be checked for, as issue codes. */
export function receiptIssues(receipt: Pick<Receipt, 'parsedData' | 'metadata'>): string[] {
  const parsed = receipt.parsedData;
  // A date read both ways says nothing once someone changed or confirmed the date.
  const issues = (parsed?.validationIssues ?? []).filter(
    issue => !isStaleDateReadingNote(issue, parsed?.date, parsed?.dateOrderConfirmed),
  );
  if (typeof parsed?.amount !== 'number') issues.push('missing_amount');
  if (!parsed?.date) issues.push('missing_date');
  if (receipt.metadata?.potentialDuplicates?.length) issues.push('potential_duplicate');
  return issues;
}
