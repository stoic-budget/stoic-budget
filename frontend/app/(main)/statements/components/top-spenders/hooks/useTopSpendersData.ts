import { resolveBankLogo } from '@bank-logos';
import type { useTopSpendersState } from '@/app/(main)/statements/components/top-spenders/hooks/useTopSpendersState';
import type { TopSpenderAggregateRow } from '@/app/(main)/statements/components/top-spenders/top-spenders.types';
import {
  type TopBoardData,
  type TopBoardRow,
  useTopBoard,
} from '@/app/(main)/statements/hooks/useTopBoard';

type WorkspaceLike = { id: string; name?: string | null };

type Params = {
  currentWorkspace: WorkspaceLike | null | undefined;
  month: Date;
  state: ReturnType<typeof useTopSpendersState>;
};

export type TopSpendersDataReturn = TopBoardData<TopSpenderAggregateRow>;

/** The bank as the logos list names it; a name it does not know stays as written. */
export const bankDisplayName = (bankName: string): string => {
  const resolved = resolveBankLogo(bankName);
  return resolved && resolved.key !== 'other' ? resolved.displayName : bankName;
};

const toRow = (row: TopBoardRow): TopBoardRow & TopSpenderAggregateRow => ({
  ...row,
  company: bankDisplayName(row.label),
});

/** The Top spenders table: the banks the counted rows came from, summed by the server. */
export const useTopSpendersData = ({
  currentWorkspace,
  month,
  state,
}: Params): TopSpendersDataReturn =>
  useTopBoard(
    {
      groupBy: 'statement',
      flowType: state.activeFlowType,
      sortKey: state.sortKey,
      selectedRowId: state.selectedRowId,
      month,
      workspaceName: currentWorkspace?.name ?? undefined,
    },
    toRow,
  );
