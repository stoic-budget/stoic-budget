'use client';

import React from 'react';
import type { Command } from '@/app/components/command-palette/command-registry';
import { Download } from '@/app/components/icons';
import { useIntlayer } from '@/app/i18n';
import type { StatementsStatement } from './statementsViewTypes';
import {
  type DocumentSelectionView,
  useDocumentSelectionCommands,
} from './useDocumentSelectionCommands';
import { useDocumentsExport } from './useDocumentsExport';

export const DOWNLOAD_ALL_ACTION = 'documents.downloadAll';

/**
 * What the "N selected" menu offers: the commands for the selection and, when
 * the list has more than that, everything the filters found as one ZIP. The
 * selection itself never leaves the page on screen.
 */
export function useSelectionActions(
  v: DocumentSelectionView & { displayStatements: StatementsStatement[] },
  push: (href: string) => void,
): Command[] {
  const commands = useDocumentSelectionCommands(v, push);
  const exportDocuments = useDocumentsExport();
  const text = useIntlayer('documentsZip');
  const total = v.displayStatements.length;
  if (v.selectedCount === 0 || total <= v.selectedCount) {
    return commands;
  }
  const downloadAll: Command = {
    id: DOWNLOAD_ALL_ACTION,
    group: 'page',
    label: text.downloadAll.value.replace('{count}', String(total)),
    icon: React.createElement(Download, { size: 18 }),
    run: () => void exportDocuments(v.displayStatements),
  };
  return commands.flatMap(command =>
    command.id === 'documents.export' ? [command, downloadAll] : [command],
  );
}
