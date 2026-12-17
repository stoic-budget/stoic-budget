'use client';

import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '@/app/hooks/useAuth';
import apiClient from '@/app/lib/api';
import { invalidateFinancialData } from '@/app/lib/invalidate-document-lists';
import { apiQueryDecoded, type ContractInput } from '@/app/lib/query-fn-schema';
import type { TrashListItemModel } from '../components/TrashListItem';
import type { TrashLabels } from '../components/trash-labels';
import { restoredMessage } from '../components/trash-utils';

export type TrashFile = TrashListItemModel & {
  status?: string;
  itemType?: string | null;
  resourceType?: string | null;
  objectType?: string | null;
  type?: string | null;
};

/** The files in the trash and what can be done to them: restore, delete for good, empty. */
export function useTrashFiles(labels: TrashLabels, tx: (path: string[]) => string) {
  const { user } = useAuth();
  const [files, setFiles] = useState<TrashFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[]>([]);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [emptyConfirmOpen, setEmptyConfirmOpen] = useState(false);
  const [confirmLoading, setConfirmLoading] = useState(false);

  useEffect(() => {
    if (!user) {
      return;
    }
    setLoading(true);
    void apiQueryDecoded({
      url: '/storage/files',
      params: { deleted: 'only' },
      contract: 'StorageFileList',
    })
      .then(setFiles)
      .catch(error => {
        console.error('Failed to load trash files:', error);
        toast.error(labels.loadError);
      })
      .finally(() => setLoading(false));
  }, [user]);

  const removeFilesFromState = (ids: string[]) => {
    if (ids.length === 0) {
      return;
    }
    setFiles(prev => prev.filter(file => !ids.includes(file.id)));
    setSelectedIds(prev => prev.filter(id => !ids.includes(id)));
  };

  const restore = async (request: () => Promise<{ data: unknown }>, ids: string[]) => {
    const toastId = toast.loading(labels.restoreLoading);
    await (async () => {
      const answer = await request();
      removeFilesFromState(ids);
      // A restored statement's rows count again in every figure.
      invalidateFinancialData();
      toast.success(restoredMessage(tx, answer.data), { id: toastId });
    })().catch(error => {
      console.error('Failed to restore trash files:', error);
      toast.error(labels.restoreFailed, { id: toastId });
    });
  };

  const handleRestore = (id: string) =>
    restore(() => apiClient.post(`/storage/files/${id}/trash/restore`), [id]);

  const handleBulkRestore = () =>
    selectedIds.length === 0
      ? Promise.resolve()
      : restore(
          () =>
            apiClient.post('/storage/files/trash/bulk/restore', {
              statementIds: selectedIds,
            } satisfies ContractInput<'BulkFileActionBody'>),
          selectedIds,
        );

  const openDeleteConfirm = (ids: string[]) => {
    if (ids.length === 0) {
      return;
    }
    setPendingDeleteIds(ids);
    setDeleteConfirmOpen(true);
  };

  const closeDeleteConfirm = () => {
    if (confirmLoading) {
      return;
    }
    setDeleteConfirmOpen(false);
    setPendingDeleteIds([]);
  };

  const closeEmptyConfirm = () => {
    if (!confirmLoading) {
      setEmptyConfirmOpen(false);
    }
  };

  const deleteForGood = async (ids: string[], done: () => void) => {
    const toastId = toast.loading(labels.deleteLoading);
    setConfirmLoading(true);
    await (async () => {
      if (ids.length === 1) {
        await apiClient.delete(`/storage/files/${ids[0]}/trash`);
      } else {
        await apiClient.post('/storage/files/bulk/trash/delete', {
          statementIds: ids,
        } satisfies ContractInput<'BulkFileActionBody'>);
      }
      removeFilesFromState(ids);
      done();
      toast.success(labels.deleteSuccess, { id: toastId });
    })()
      .catch(error => {
        console.error('Failed to permanently delete trash files:', error);
        toast.error(labels.deleteFailed, { id: toastId });
      })
      .finally(() => setConfirmLoading(false));
  };

  const confirmDelete = () => {
    if (pendingDeleteIds.length === 0) {
      return Promise.resolve();
    }
    return deleteForGood([...pendingDeleteIds], () => {
      setDeleteConfirmOpen(false);
      setPendingDeleteIds([]);
    });
  };

  const confirmEmptyTrash = () => {
    if (files.length === 0) {
      setEmptyConfirmOpen(false);
      return Promise.resolve();
    }
    return deleteForGood(
      files.map(file => file.id),
      () => setEmptyConfirmOpen(false),
    );
  };

  return {
    files,
    loading,
    selectedIds,
    setSelectedIds,
    pendingDeleteCount: pendingDeleteIds.length,
    deleteConfirmOpen,
    emptyConfirmOpen,
    confirmLoading,
    openEmptyConfirm: () => setEmptyConfirmOpen(true),
    openDeleteConfirm,
    closeDeleteConfirm,
    closeEmptyConfirm,
    handleRestore,
    handleBulkRestore,
    confirmDelete,
    confirmEmptyTrash,
  };
}
