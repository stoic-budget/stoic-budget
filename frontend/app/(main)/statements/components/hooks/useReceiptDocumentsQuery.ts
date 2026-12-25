'use client';

import { type UseQueryResult, useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { receiptDocumentsApi } from '@/app/lib/api';
import { fetchAllPages } from '@/app/lib/fetch-all-pages';
import { queryKeys } from '@/app/lib/query-keys';
import { hasReceiptAmount, type ReceiptDocument } from '../receipt-document-mapping';
import type { RowsFilter } from '../StatementsListView.utils';
import { useReceiptArrivals } from './useReceiptArrivals';

/** The most the server answers in one request. */
const RECEIPTS_PER_REQUEST = 100;

export interface UseReceiptDocumentsQueryParams {
  categoryId?: string | null;
  /** A chart's merchant and period, as the statements are asked for them. */
  rowsFilter?: RowsFilter | null;
  receiptStatus?: string | null;
  /** Only receipts whose payment belongs to a subscription. */
  subscription?: boolean;
  enabled: boolean;
}

export function useReceiptDocumentsQuery({
  categoryId,
  rowsFilter,
  receiptStatus,
  subscription,
  enabled,
}: UseReceiptDocumentsQueryParams): UseQueryResult<ReceiptDocument[], Error> {
  const workspaceId = useWorkspaceId();
  // Every receipt, not one server page: the list merges them with the statements
  // and pages the whole on the client, so one server page showed at most 30.
  const params = {
    includeInvalid: false,
    // Scans without a recognised amount still belong in the list (as "Needs review").
    includeLinkedScans: true,
    ...(categoryId ? { categoryId } : {}),
    ...(rowsFilter ?? {}),
    ...(receiptStatus ? { status: receiptStatus } : {}),
    ...(subscription ? { subscription } : {}),
  };

  // When a specific status is requested (e.g. needs_review), show all matching
  // receipts regardless of whether an amount was parsed. Otherwise filter to
  // amount-present only.
  //
  // select обязан быть стабильным по ссылке: инлайн-стрелка пересчитывала бы
  // фильтр на каждый рендер и отдавала новый массив, отменяя structural sharing.
  const selectByAmount = useCallback(
    (receipts: ReceiptDocument[]): ReceiptDocument[] =>
      receiptStatus ? receipts : receipts.filter(hasReceiptAmount),
    [receiptStatus],
  );

  const listKey = queryKeys.receiptDocuments({ workspaceId, params });
  const list = useQuery({
    queryKey: listKey,
    // Сырой список кладётся в кэш нефильтрованным, поэтому смена receiptStatus
    // меняет только select и не вызывает повторный запрос.
    // Once per id: a receipt arriving between two requests shifts the pages.
    queryFn: async () =>
      uniqueById(
        await fetchAllPages<ReceiptDocument>(RECEIPTS_PER_REQUEST, async (_page, offset) => {
          const response = await receiptDocumentsApi.listReceipts({
            ...params,
            limit: RECEIPTS_PER_REQUEST,
            offset,
          });
          const receipts = Array.isArray(response.data?.receipts) ? response.data.receipts : [];
          const total = Number(response.data?.total);
          return { items: receipts, total: Number.isFinite(total) ? total : receipts.length };
        }),
      ),
    enabled: enabled && Boolean(workspaceId),
    select: selectByAmount,
  });
  useReceiptArrivals({
    workspaceId,
    params,
    enabled: enabled && Boolean(workspaceId),
    listKey,
    refetch: list.refetch,
  });
  return list;
}

const uniqueById = (receipts: ReceiptDocument[]): ReceiptDocument[] => [
  ...new Map(receipts.map(receipt => [receipt.id, receipt])).values(),
];
