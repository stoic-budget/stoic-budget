import toast from 'react-hot-toast';
import { useIntlayer } from '@/app/i18n';
import apiClient from '@/app/lib/api';
import { blobOf } from '@/app/lib/blob-of';
import { APP_SLUG } from '@/app/lib/brand';
import type { ContractInput } from '@/app/lib/query-fn-schema';
import {
  getExportEndpoint,
  isFileWithheld,
  isScanReceiptStatement,
  type StatementLike,
} from '../StatementsListView.utils';

/** Long enough to read that files are missing from what was just saved. */
const MISSING_FILES_TOAST_MS = 10_000;

function saveFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/** Saves the files of these documents and answers how many are missing from the ZIP. */
async function downloadZip(documents: StatementLike[]): Promise<number> {
  const idsOf = (rows: StatementLike[]): string[] => rows.map(row => row.id);
  const response = await apiClient.post(
    '/statements/export-zip',
    {
      receiptIds: idsOf(documents.filter(isScanReceiptStatement)),
      statementIds: idsOf(documents.filter(row => !isScanReceiptStatement(row))),
    } satisfies ContractInput<'ExportDocumentsBody'>,
    { responseType: 'blob' },
  );
  saveFile(blobOf(response), `${APP_SLUG}-documents.zip`);
  return Number(response.headers['x-missing-files']) || 0;
}

/** One document is saved as it is, several as one ZIP. Answers whether anything was saved. */
export function useDocumentsExport(): (documents: StatementLike[]) => Promise<boolean> {
  const selectionText = useIntlayer('statementsSelection');
  const zipText = useIntlayer('documentsZip');

  const exportOne = async (document: StatementLike): Promise<boolean> => {
    try {
      const response = await apiClient.get(getExportEndpoint(document), { responseType: 'blob' });
      saveFile(
        blobOf(response),
        (document as { fileName?: string }).fileName ?? `${document.id}.pdf`,
      );
      toast.success(selectionText.exported.value.replace('{count}', '1'));
      return true;
    } catch (error) {
      console.error(`Failed to export document ${document.id}:`, error);
      toast.error(selectionText.exportFailed.value);
      return false;
    }
  };

  const exportZip = async (documents: StatementLike[]): Promise<boolean> => {
    const toastId = toast.loading(zipText.preparing.value);
    try {
      const missing = await downloadZip(documents);
      if (missing > 0) {
        toast.error(zipText.partial.value.replace('{count}', String(missing)), {
          id: toastId,
          duration: MISSING_FILES_TOAST_MS,
        });
      } else {
        toast.success(zipText.done.value, { id: toastId });
      }
      return true;
    } catch (error) {
      console.error('Failed to export documents as a ZIP:', error);
      toast.error(zipText.failed.value, { id: toastId });
      return false;
    }
  };

  return async all => {
    // A file that is not this viewer's to open is left out, as the server leaves it out.
    const documents = all.filter(document => !isFileWithheld(document));
    if (documents.length === 0) {
      return false;
    }
    return documents.length === 1 ? exportOne(documents[0]) : exportZip(documents);
  };
}
