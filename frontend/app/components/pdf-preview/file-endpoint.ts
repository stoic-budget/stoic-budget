import { apiBaseUrl } from '@/app/lib/api';

/** Where a statement's or a receipt's own file is read from. */
export function getFileEndpoint(source: 'statement' | 'receipt', fileId: string): string {
  if (source === 'receipt') {
    return `${apiBaseUrl}/receipts/${fileId}/file`;
  }

  return `${apiBaseUrl}/statements/${fileId}/file`;
}
