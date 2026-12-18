'use client';
import { resolveBankLogo } from '@bank-logos';
import type React from 'react';
import { useMemo, useState } from 'react';
import ConfirmModal from '@/app/components/ConfirmModal';
import { AppPagination } from '@/app/components/ui/pagination';
import { useIntlayer, useLocale } from '@/app/i18n';
import { toggleSelectAllVisible, toggleStatementSelection } from '@/app/lib/statement-selection';
import { resolveLocaleTag } from '@/app/lib/user-format';
import { formatStoredDateWithOptions } from '@/app/lib/user-format-store';
import { useTrashFiles } from '../hooks/useTrashFiles';
import { useTrashShortcuts } from '../hooks/useTrashShortcuts';
import { StatementsSearchPopover } from './filters/StatementsSearchPopover';
import { TrashEmptyState } from './receipt-trash/TrashEmptyState';
import { TrashFilesHeading, useHideFilesToolbar } from './receipt-trash/TrashFilesToolbar';
import { TrashActionsRow } from './TrashActionsRow';
import { TrashListHead } from './TrashListHead';
import { TrashListItem } from './TrashListItem';
import { TrashListSkeleton } from './TrashListSkeleton';
import { buildTrashLabels, fillTemplate } from './trash-labels';
import {
  resolvePermanentDeletionDate,
  resolveTrashEntityType,
  type TrashEntityType,
} from './trash-utils';
import { useTrashFilter } from './use-trash-filter';

const DEFAULT_TRASH_TTL_DAYS = 30;

// Ghost, like Restore and Delete beside it.
const GHOST_BUTTON: React.CSSProperties = {
  minHeight: 32,
  padding: '6px 10px',
  border: 'none',
  background: 'none',
  fontSize: 13,
  color: 'var(--text-muted)',
};

const getBankDisplayName = (bankName: string) => {
  const resolved = resolveBankLogo(bankName);
  return resolved && resolved.key !== 'other' ? resolved.displayName : bankName;
};

export default function TrashListView() {
  const t = useIntlayer('statementsPage');
  const { locale } = useLocale();
  const localeCode = resolveLocaleTag(locale);
  const { tx, labels } = buildTrashLabels(t);
  const trash = useTrashFiles(labels, tx);
  const { files, selectedIds, setSelectedIds } = trash;
  const [search, setSearch] = useState('');
  const list = useTrashFilter(files, search, setSelectedIds);
  const hideFilesToolbar = useHideFilesToolbar(files.length);
  useTrashShortcuts({
    enabled: !hideFilesToolbar && !trash.loading,
    selectedCount: selectedIds.length,
    onSelectAll: () => setSelectedIds(prev => toggleSelectAllVisible(prev, list.visibleIds, true)),
    onClearSelection: () => setSelectedIds([]),
    onRestore: () => void trash.handleBulkRestore(),
    onDelete: () => trash.openDeleteConfirm(selectedIds),
  });
  const trashTtlDays = useMemo(() => {
    const parsed = Number.parseInt(process.env.NEXT_PUBLIC_STORAGE_TRASH_TTL_DAYS || '', 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_TRASH_TTL_DAYS;
  }, []);

  const entityTypeLabelByType: Record<TrashEntityType, string> = {
    statement: labels.entityTypeStatement,
    table: labels.entityTypeTable,
    workspace: labels.entityTypeWorkspace,
  };

  const formatDateTime = (value?: string | Date | null) => {
    const date = value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) {
      return '—';
    }
    return formatStoredDateWithOptions(
      date,
      { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' },
      localeCode,
    );
  };

  const warning = (message: string) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <p style={{ color: 'var(--text-muted)', lineHeight: 1.6 }}>{message}</p>
      <p style={{ fontSize: 14, fontWeight: 500, color: 'var(--money-down)' }}>
        {labels.irreversibleWarning}
      </p>
    </div>
  );

  return (
    <div className="container-shared seneca-trash-list" hidden={hideFilesToolbar}>
      <TrashFilesHeading />
      <div className="seneca-trash-list__body">
        <div className="seneca-trash-list__block">
          <TrashActionsRow
            selectedLabel={fillTemplate(labels.selectedCountTemplate, {
              count: selectedIds.length,
            })}
            restoreLabel={labels.restore}
            deleteLabel={labels.delete}
            emptyLabel={labels.emptyTrash}
            search={
              <StatementsSearchPopover
                value={search}
                onApply={setSearch}
                applyLabel={labels.apply}
                hint={labels.searchHint}
                buttonStyle={GHOST_BUTTON}
              />
            }
            selectionDisabled={selectedIds.length === 0}
            emptyDisabled={files.length === 0}
            onRestore={() => void trash.handleBulkRestore()}
            onDelete={() => trash.openDeleteConfirm(selectedIds)}
            onEmpty={trash.openEmptyConfirm}
          />
          {trash.loading ? (
            <TrashListSkeleton labels={labels} />
          ) : list.filtered.length === 0 ? (
            <TrashEmptyState title={labels.emptyTitle} description={labels.emptyDescription} />
          ) : (
            <div className="seneca-trash-list__items">
              <TrashListHead
                labels={labels}
                checked={list.allVisibleSelected(selectedIds)}
                indeterminate={selectedIds.length > 0 && !list.allVisibleSelected(selectedIds)}
                onToggleAll={checked =>
                  setSelectedIds(prev => toggleSelectAllVisible(prev, list.visibleIds, checked))
                }
              />
              {list.pageFiles.map(file => {
                const entityType = resolveTrashEntityType(
                  file as unknown as Record<string, unknown>,
                );
                const bankName = (file.bankName || '').trim();
                return (
                  <TrashListItem
                    key={file.id}
                    item={{ ...file, bankName: bankName || 'other', entityType }}
                    selected={selectedIds.includes(file.id)}
                    onToggleSelect={() =>
                      setSelectedIds(prev => toggleStatementSelection(prev, file.id))
                    }
                    onRestore={() => void trash.handleRestore(file.id)}
                    onDelete={() => trash.openDeleteConfirm([file.id])}
                    bankDisplayName={bankName ? getBankDisplayName(bankName) : ''}
                    typeLabel={entityTypeLabelByType[entityType]}
                    deletedAtLabel={formatDateTime(file.deletedAt)}
                    autoDeleteAtLabel={formatDateTime(
                      resolvePermanentDeletionDate(file.deletedAt, trashTtlDays),
                    )}
                    deletedAtCaption={labels.deletedAtHeader}
                    autoDeleteAtCaption={labels.autoDeleteHeader}
                    restoreLabel={labels.restore}
                    deleteLabel={labels.delete}
                  />
                );
              })}
            </div>
          )}
        </div>

        {!trash.loading && list.filtered.length > 0 ? (
          <div className="seneca-trash-list__pagination">
            <div style={{ fontSize: 14, color: 'var(--text-muted)' }}>
              {fillTemplate(labels.paginationShown, {
                from: list.rangeStart,
                to: list.rangeEnd,
                count: list.filtered.length,
              })}
            </div>
            <div className="seneca-trash-list__pagination-info">
              <span style={{ fontSize: 14, minWidth: 120, textAlign: 'center' }}>
                {fillTemplate(labels.paginationPageOf, {
                  page: list.currentPage,
                  count: list.totalPages,
                })}
              </span>
              <AppPagination
                page={list.currentPage}
                total={list.totalPages}
                onChange={list.setPage}
              />
            </div>
          </div>
        ) : null}
      </div>

      <ConfirmModal
        isOpen={trash.deleteConfirmOpen}
        onClose={trash.closeDeleteConfirm}
        onConfirm={() => void trash.confirmDelete()}
        title={labels.confirmDeleteTitle}
        message={warning(
          labels.confirmDeleteMessage.replace('{count}', String(trash.pendingDeleteCount)),
        )}
        confirmText={labels.confirmDelete}
        cancelText={labels.confirmCancel}
        isDestructive={true}
        isLoading={trash.confirmLoading}
      />

      <ConfirmModal
        isOpen={trash.emptyConfirmOpen}
        onClose={trash.closeEmptyConfirm}
        onConfirm={() => void trash.confirmEmptyTrash()}
        title={labels.confirmEmptyTitle}
        message={warning(labels.confirmEmptyMessage)}
        confirmText={labels.confirmEmpty}
        cancelText={labels.confirmCancel}
        isDestructive={true}
        isLoading={trash.confirmLoading}
      />
    </div>
  );
}
