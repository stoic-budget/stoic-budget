import { useEffect, useMemo, useState } from 'react';
import { areAllVisibleSelected } from '@/app/lib/statement-selection';
import type { TrashFile } from '../hooks/useTrashFiles';

const PAGE_SIZE = 30;

const deletedTime = (file: TrashFile): number => {
  const value = file.deletedAt || file.createdAt;
  const timestamp = value ? new Date(value).getTime() : 0;
  return Number.isFinite(timestamp) ? timestamp : 0;
};

/** What the trash list shows: files matching the search, newest deletion first, one page at a time. */
export function useTrashFilter(
  files: TrashFile[],
  search: string,
  setSelectedIds: (update: (prev: string[]) => string[]) => void,
) {
  const [page, setPage] = useState(1);

  // A new search starts again from the first page.
  useEffect(() => {
    setPage(1);
  }, [search]);

  const filtered = useMemo(() => {
    const needle = search.toLowerCase();
    const matching = needle
      ? files.filter(
          file =>
            (file.fileName || '').toLowerCase().includes(needle) ||
            (file.bankName || '').toLowerCase().includes(needle),
        )
      : files;
    return [...matching].sort((a, b) => deletedTime(b) - deletedTime(a));
  }, [files, search]);

  // A file filtered out or gone is no longer selected.
  useEffect(() => {
    const visible = new Set(filtered.map(file => file.id));
    setSelectedIds(prev => prev.filter(id => visible.has(id)));
  }, [filtered, setSelectedIds]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageFiles = useMemo(
    () => filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    [filtered, currentPage],
  );
  const visibleIds = useMemo(() => pageFiles.map(file => file.id), [pageFiles]);

  return {
    filtered,
    pageFiles,
    visibleIds,
    allVisibleSelected: (selectedIds: string[]) => areAllVisibleSelected(selectedIds, visibleIds),
    currentPage,
    totalPages,
    setPage,
    rangeStart: filtered.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1,
    rangeEnd: Math.min(filtered.length, currentPage * PAGE_SIZE),
  };
}
