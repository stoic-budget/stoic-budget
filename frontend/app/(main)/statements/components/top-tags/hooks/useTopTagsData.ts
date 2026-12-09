import type { TopCategoriesDataReturn } from '@/app/(main)/statements/components/top-categories/hooks/useTopCategoriesData';
import type { useTopCategoriesState } from '@/app/(main)/statements/components/top-categories/hooks/useTopCategoriesState';
import type { TopCategoryAggregateRow } from '@/app/(main)/statements/components/top-categories.utils';
import { type TopBoardRow, useTopBoard } from '@/app/(main)/statements/hooks/useTopBoard';

type WorkspaceLike = { id: string; name?: string | null };

type Params = {
  currentWorkspace: WorkspaceLike | null | undefined;
  month: Date;
  state: ReturnType<typeof useTopCategoriesState>;
};

/** A tag row reads as a category row: its name sits where a category's does. */
const toRow = (row: TopBoardRow): TopBoardRow & TopCategoryAggregateRow => ({
  ...row,
  category: row.label,
});

/**
 * The Top tags table: the server's rows. A row with two tags is in both tag rows, and the totals
 * count it once; nothing is picked or added here.
 */
export const useTopTagsData = ({
  currentWorkspace,
  month,
  state,
}: Params): TopCategoriesDataReturn =>
  useTopBoard(
    {
      groupBy: 'tag',
      flowType: state.activeFlowType,
      sortKey: state.sortKey,
      selectedRowId: state.selectedRowId,
      month,
      workspaceName: currentWorkspace?.name ?? undefined,
    },
    toRow,
  );
