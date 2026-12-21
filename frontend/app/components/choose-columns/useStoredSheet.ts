'use client';

import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import type { ImportFrom } from '@/app/components/import-wizard/import-choices';
import { useIntlayer } from '@/app/i18n';
import apiClient from '@/app/lib/api';
import { getApiErrorMessage } from '@/app/lib/api-error';
import { apiQueryDecoded } from '@/app/lib/query-fn-schema';

export interface StoredSheet {
  file: File;
  from: ImportFrom;
}

/** The wizard reads a file by its extension; a stored one may carry another. */
const sheetName = (fileName: string, fileType: string): string =>
  /\.(csv|tsv|xlsx|xls)$/i.test(fileName) ? fileName : `${fileName}.${fileType}`;

async function readStoredSheet(id: string): Promise<StoredSheet> {
  // Refused here, before the columns are mapped, when a replacement would lose work.
  const replaceable = await apiQueryDecoded({
    url: `/entity-imports/replaceable/${id}`,
    contract: 'ReplaceableStatement',
  });
  const statement = await apiQueryDecoded({
    url: `/statements/${id}`,
    contract: 'StatementDetail',
  });
  const stored = await apiClient.get(`/statements/${id}/file`, { responseType: 'blob' });
  const accounts = statement.walletId
    ? await apiQueryDecoded({ url: '/wallets', contract: 'WalletList' })
    : [];
  const account = accounts.find(item => item.id === statement.walletId);
  return {
    file: new File([stored.data as Blob], sheetName(statement.fileName, statement.fileType)),
    from: {
      id: account?.id,
      currency: (account?.currency ?? statement.currency).toUpperCase(),
      replaces: id,
      replacesRows: replaceable.rows,
    },
  };
}

/** The statement's own file and account, or null until read. */
export function useStoredSheet(id: string, onFailed: () => void): StoredSheet | null {
  const t = useIntlayer('importWizard');
  const [sheet, setSheet] = useState<StoredSheet | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: read once per statement
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    let cancelled = false;
    readStoredSheet(id).then(
      read => {
        if (!cancelled) {
          setSheet(read);
        }
      },
      (error: unknown) => {
        if (!cancelled) {
          onFailed();
          toast.error(getApiErrorMessage(error, t.errors.readFailed.value));
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [id]);

  return sheet;
}
