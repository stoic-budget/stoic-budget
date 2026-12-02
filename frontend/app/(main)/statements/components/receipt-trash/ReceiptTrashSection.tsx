'use client';

import { useState } from 'react';
import toast from 'react-hot-toast';
import ConfirmModal from '@/app/components/ConfirmModal';
import { RotateCcw, Trash2 } from '@/app/components/icons';
import { AppPagination } from '@/app/components/ui/pagination';
import { useIntlayer, useLocale } from '@/app/i18n';
import { translateErrorCode } from '@/app/lib/api-error';
import type { ReceiptRestoreResult } from '@/app/lib/contracts';
import { formatMoney } from '@/app/lib/format-money';
import { resolveLocaleTag } from '@/app/lib/user-format';
import { formatStoredDateWithOptions } from '@/app/lib/user-format-store';
import { RECEIPT_TRASH_PAGE_SIZE, useReceiptTrash } from '../../hooks/useReceiptTrash';
import { ReceiptTrashRow } from './ReceiptTrashRow';
import { type RestoreNoticeLabels, restoreNotice } from './restore-notice';

const DATE_TIME = {
  year: 'numeric',
  month: 'short',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
} as const;

const text = (node: unknown): string =>
  typeof node === 'string' ? node : String((node as { value?: unknown })?.value ?? node);

/**
 * The receipts in the trash, in the statements' Trash view (#649): each row says
 * when it was deleted and when it is purged for good; a restore answers what
 * became of its expense, and never promises one.
 */
export function ReceiptTrashSection() {
  const t = useIntlayer('receiptTrash');
  const s = useIntlayer('statementsPage');
  const { locale } = useLocale();
  const localeCode = resolveLocaleTag(locale);
  const { data, loading, failed, page, setPage, restore, purge, empty } = useReceiptTrash();
  const [selected, setSelected] = useState<string[]>([]);
  const [notices, setNotices] = useState<Array<{ lines: string[]; needsAttention: boolean }>>([]);
  const [pendingDelete, setPendingDelete] = useState<string[] | null>(null);
  const [emptyOpen, setEmptyOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const trash = s.trash;
  const label = (key: string) => text((trash as unknown as Record<string, unknown>)[key]);
  const noticeLabels: RestoreNoticeLabels = {
    restored: text(t.restored),
    expenseBack: text(t.expenseBack),
    expenseAlreadyBack: text(t.expenseAlreadyBack),
    expenseAlreadyUndone: text(t.expenseAlreadyUndone),
    expenseNotRestored: text(t.expenseNotRestored),
    statementBack: text(t.statementBack),
    possibleDuplicate: text(t.possibleDuplicate),
  };
  const when = (iso: string) => formatStoredDateWithOptions(new Date(iso), DATE_TIME, localeCode);

  const run = async (work: () => Promise<void>, failure: string) => {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      console.error(failure, error);
      toast.error(failure);
    } finally {
      setBusy(false);
    }
  };

  const restoreIds = (ids: string[]) =>
    run(async () => {
      const results: ReceiptRestoreResult[] = [];
      for (const id of ids) results.push(await restore(id));
      setSelected(prev => prev.filter(id => !ids.includes(id)));
      setNotices(prev => [
        ...results.map(result =>
          restoreNotice(result, noticeLabels, code => translateErrorCode(code, undefined) ?? code),
        ),
        ...prev,
      ]);
    }, text(trash.restoreFailed));

  const confirmDelete = () =>
    run(async () => {
      const ids = pendingDelete ?? [];
      await purge(ids);
      setSelected(prev => prev.filter(id => !ids.includes(id)));
      setPendingDelete(null);
      toast.success(text(trash.deleteSuccess));
    }, text(trash.deleteFailed));

  const confirmEmpty = () =>
    run(async () => {
      await empty();
      setSelected([]);
      setEmptyOpen(false);
      toast.success(text(trash.deleteSuccess));
    }, text(trash.deleteFailed));

  const receipts = data?.receipts ?? [];
  if (failed) return <p className="seneca-receipt-trash__error">{label('loadError')}</p>;
  if (loading && !data) return null;
  if (receipts.length === 0 && notices.length === 0) return null;

  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / RECEIPT_TRASH_PAGE_SIZE));
  return (
    <section className="seneca-receipt-trash" aria-label={text(t.title)}>
      <div className="seneca-receipt-trash__header">
        <h2 className="seneca-receipt-trash__title">
          {text(t.title)} ({data?.total ?? 0})
        </h2>
        <div className="seneca-trash-list__actions-row">
          <button
            type="button"
            disabled={busy || selected.length === 0}
            onClick={() => void restoreIds(selected)}
            className="seneca-trash-list__restore-btn"
          >
            <RotateCcw size={14} />
            {label('restore')}
          </button>
          <button
            type="button"
            disabled={busy || selected.length === 0}
            onClick={() => setPendingDelete(selected)}
            className="seneca-trash-list__delete-btn"
          >
            <Trash2 size={14} />
            {label('delete')}
          </button>
          <button
            type="button"
            disabled={busy || receipts.length === 0}
            onClick={() => setEmptyOpen(true)}
            className="seneca-trash-list__empty-btn"
          >
            <Trash2 size={14} />
            {text(t.emptyReceiptTrash)}
          </button>
        </div>
      </div>

      {notices.map((notice, index) => (
        <div
          // The newest first; a notice has no id of its own.
          key={`${index}-${notice.lines[0]}`}
          role="status"
          className={`seneca-receipt-trash__notice${notice.needsAttention ? ' is-warning' : ''}`}
        >
          <ul>
            {notice.lines.map(line => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => setNotices(prev => prev.filter((_, at) => at !== index))}
            className="seneca-receipt-trash__dismiss"
          >
            {text(t.dismiss)}
          </button>
        </div>
      ))}

      <div className="seneca-trash-list__items">
        {receipts.map(receipt => (
          <ReceiptTrashRow
            key={receipt.id}
            receipt={receipt}
            selected={selected.includes(receipt.id)}
            onToggleSelect={() =>
              setSelected(prev =>
                prev.includes(receipt.id)
                  ? prev.filter(id => id !== receipt.id)
                  : [...prev, receipt.id],
              )
            }
            onRestore={() => void restoreIds([receipt.id])}
            onDelete={() => setPendingDelete([receipt.id])}
            amountLabel={
              receipt.amount !== null && receipt.currency
                ? formatMoney(receipt.amount, receipt.currency, locale)
                : ''
            }
            dateLabel={receipt.date ?? ''}
            deletedAtLabel={when(receipt.deletedAt)}
            purgesAtLabel={when(receipt.purgesAt)}
            deletedAtCaption={text(trash.listHeader.deletedAt)}
            purgesAtCaption={text(trash.listHeader.willDeleteAt)}
            typeLabel={text(trash.listHeader.receipt)}
            restoreLabel={label('restore')}
            deleteLabel={label('delete')}
            expenseHint={text(t.expenseHint)}
          />
        ))}
      </div>

      {pages > 1 ? <AppPagination page={page} total={pages} onChange={setPage} /> : null}

      <ConfirmModal
        isOpen={pendingDelete !== null}
        onClose={() => (busy ? undefined : setPendingDelete(null))}
        onConfirm={() => void confirmDelete()}
        title={label('confirmDeleteTitle')}
        message={text(t.confirmDeleteMessage).replace(
          '{count}',
          String(pendingDelete?.length ?? 0),
        )}
        confirmText={label('confirmDelete')}
        cancelText={label('confirmCancel')}
        isDestructive={true}
        isLoading={busy}
      />
      <ConfirmModal
        isOpen={emptyOpen}
        onClose={() => (busy ? undefined : setEmptyOpen(false))}
        onConfirm={() => void confirmEmpty()}
        title={label('confirmEmptyTitle')}
        message={text(t.confirmEmptyMessage)}
        confirmText={label('confirmEmpty')}
        cancelText={label('confirmCancel')}
        isDestructive={true}
        isLoading={busy}
      />
    </section>
  );
}
