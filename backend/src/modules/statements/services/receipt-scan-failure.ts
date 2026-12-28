import type { ErrorCode } from '../../../common/errors/app-error';
import { isDateReadingNote } from '../../../common/utils/document-date.util';

/** Why a receipt scan failed, as the error the upload answers with. */
export function receiptScanFailure(receipt: {
  metadata?: Record<string, unknown> | null;
  parsedData?: Record<string, unknown> | null;
}): [ErrorCode, { reason: string }?] {
  const metadataError = receipt.metadata?.processingError;
  if (typeof metadataError === 'string' && metadataError.trim()) {
    return ['RECEIPT_SCAN_FAILED', { reason: metadataError }];
  }

  const parsedIssues = receipt.parsedData?.validationIssues;
  if (Array.isArray(parsedIssues)) {
    // A date read both ways is a note for the reader, not why a scan failed.
    const firstIssue = parsedIssues.find(
      issue => typeof issue === 'string' && issue.trim() && !isDateReadingNote(issue),
    );
    if (typeof firstIssue === 'string') {
      return ['RECEIPT_SCAN_FAILED', { reason: firstIssue }];
    }
  }

  return ['RECEIPT_SCAN_UNPROCESSABLE'];
}
