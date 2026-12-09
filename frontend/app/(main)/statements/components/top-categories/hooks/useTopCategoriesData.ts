import type { useTopCategoriesState } from '@/app/(main)/statements/components/top-categories/hooks/useTopCategoriesState';
import type { TopCategoryAggregateRow } from '@/app/(main)/statements/components/top-categories.utils';
import {
  type TopBoardData,
  type TopBoardRow,
  useTopBoard,
} from '@/app/(main)/statements/hooks/useTopBoard';

type WorkspaceLike = { id: string; name?: string | null };

type Params = {
  currentWorkspace: WorkspaceLike | null | undefined;
  month: Date;
  state: ReturnType<typeof useTopCategoriesState>;
};

export type TopCategoriesDataReturn = TopBoardData<TopCategoryAggregateRow>;

const toRow = (row: TopBoardRow): TopBoardRow & TopCategoryAggregateRow => ({
  ...row,
  category: row.label,
});

/** The Top categories table: the server's rows, the same ones the reports count. */
export const useTopCategoriesData = ({
  currentWorkspace,
  month,
  state,
}: Params): TopCategoriesDataReturn =>
  useTopBoard(
    {
      groupBy: 'category',
      flowType: state.activeFlowType,
      sortKey: state.sortKey,
      selectedRowId: state.selectedRowId,
      month,
      workspaceName: currentWorkspace?.name ?? undefined,
    },
    toRow,
  );
