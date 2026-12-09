import type { useTopMerchantsState } from '@/app/(main)/statements/components/top-merchants/hooks/useTopMerchantsState';
import type { TopMerchantAggregateRow } from '@/app/(main)/statements/components/top-merchants/top-merchants.types';
import {
  type TopBoardData,
  type TopBoardRow,
  useTopBoard,
} from '@/app/(main)/statements/hooks/useTopBoard';

type WorkspaceLike = { id: string; name?: string | null };

type Params = {
  currentWorkspace: WorkspaceLike | null | undefined;
  month: Date;
  state: ReturnType<typeof useTopMerchantsState>;
};

export type TopMerchantsDataReturn = TopBoardData<TopMerchantAggregateRow>;

const toRow = (row: TopBoardRow): TopBoardRow & TopMerchantAggregateRow => ({
  ...row,
  merchant: row.label,
});

/** The Top payees table: the server's rows, the same ones the reports count. */
export const useTopMerchantsData = ({
  currentWorkspace,
  month,
  state,
}: Params): TopMerchantsDataReturn =>
  useTopBoard(
    {
      groupBy: 'payee',
      flowType: state.activeFlowType,
      sortKey: state.sortKey,
      selectedRowId: state.selectedRowId,
      month,
      workspaceName: currentWorkspace?.name ?? undefined,
    },
    toRow,
  );
