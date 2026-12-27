import type { Receipt } from '../../entities/receipt.entity';

/** What a receipt waiting in Review still lacks. */
export function receiptIssues(receipt: Receipt): string[] {
  const issues = [...(receipt.parsedData?.validationIssues ?? [])];
  if (typeof receipt.parsedData?.amount !== 'number') issues.push('missing_amount');
  if (!receipt.parsedData?.date) issues.push('missing_date');
  if (receipt.metadata?.potentialDuplicates?.length) issues.push('potential_duplicate');
  return issues;
}
