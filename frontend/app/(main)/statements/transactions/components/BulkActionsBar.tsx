'use client';

import { useState } from 'react';
import toast from 'react-hot-toast';
import StatementCategoryDrawer from '@/app/(main)/statements/[id]/edit/StatementCategoryDrawer';
import { ChevronDown } from '@/app/components/icons';
import { TagDrawer } from '@/app/components/tags/TagDrawer';
import { useBulkAnnotate } from '@/app/components/transactions/hooks/useBulkAnnotate';
import { useSetCountsAsFlow } from '@/app/components/transactions/hooks/useCountsAsFlow';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/app/components/ui/dropdown-menu';
import { useIntlayer } from '@/app/i18n';
import type { CategoryList, StorageTag } from '@/app/lib/contracts';
import { EMPTY_FILTERS } from '../transaction-filters';
import { useTransactionTotals } from '../use-transaction-totals';
import { BulkCommentDrawer } from './BulkCommentDrawer';
import { TransactionTotalsLine } from './TransactionTotalsLine';

type Picking = 'category' | 'tags' | 'comment' | null;

/**
 * What can be done to the ticked rows: a category, tags, a comment, leaving
 * them out of budgets or counting them again, and for ticked crypto rows
 * counting them as income or spending or not. The first three open the drawer
 * the app already uses for each. On a phone everything but the category folds
 * into a "More" menu, so the bar stays one line.
 */
export function BulkActionsBar({
  selected,
  categories,
  onSetCategory,
  onSetExcluded,
  onDone,
  cryptoIds = [],
}: {
  selected: ReadonlySet<string>;
  /** The ticked crypto rows: the only ones that can count as income or spending. */
  cryptoIds?: string[];
  categories: CategoryList;
  onSetCategory: (ids: string[], categoryId: string) => void;
  /** Leaves the rows out of budgets (true) or counts them again (false). */
  onSetExcluded: (ids: string[], excluded: boolean) => void;
  /** Called after tags or a comment were saved: the selection has done its job. */
  onDone: () => void;
}): React.JSX.Element {
  const t = useIntlayer('allTransactionsPage');
  const tBulk = useIntlayer('allTransactionsBulk');
  const tExcluded = useIntlayer('budgetExclusion');
  const tFlow = useIntlayer('cryptoFlow');
  const annotate = useBulkAnnotate();
  const totals = useTransactionTotals({
    period: { kind: 'all' },
    filters: EMPTY_FILTERS,
    ids: [...selected],
    enabled: selected.size > 0,
  });
  const { setCounted } = useSetCountsAsFlow();
  const count = (counted: boolean) =>
    void setCounted(cryptoIds, counted).then(done => done && onDone());
  const [picking, setPicking] = useState<Picking>(null);
  const [tags, setTags] = useState<StorageTag[]>([]);
  const close = () => setPicking(null);

  const addTags = async (): Promise<void> => {
    try {
      const result = await annotate.mutateAsync({
        txIds: [...selected],
        tagIds: tags.map(tag => tag.id),
      });
      toast.success(tBulk.tagsAdded.value);
      if (result.skippedPrivate > 0) {
        toast(tBulk.skippedPrivate.value.replace('{count}', String(result.skippedPrivate)));
      }
      setTags([]);
      close();
      onDone();
    } catch {
      toast.error(tBulk.tagsFailed.value);
    }
  };

  const addComment = async (note: string): Promise<boolean> => {
    try {
      const result = await annotate.mutateAsync({ txIds: [...selected], note });
      toast.success(tBulk.commentAdded.value);
      if (result.skippedPrivate > 0) {
        toast(tBulk.skippedPrivate.value.replace('{count}', String(result.skippedPrivate)));
      }
      if (result.skippedTooLong > 0) {
        toast(tBulk.skippedTooLong.value.replace('{count}', String(result.skippedTooLong)));
      }
      close();
      onDone();
      return true;
    } catch {
      toast.error(tBulk.commentFailed.value);
      return false;
    }
  };

  return (
    <>
      {selected.size > 0 ? (
        <div className="seneca-all-tx__bulk" role="status">
          <TransactionTotalsLine
            lead={t.selected.value.replace('{count}', String(selected.size))}
            totals={totals.data}
          />
          {/* The category drawer every other place uses, not a menu of its own. */}
          <button
            type="button"
            className="seneca-all-tx__menu-button"
            onClick={() => setPicking('category')}
          >
            {t.setCategory}
            <ChevronDown size={16} aria-hidden />
          </button>
          <button
            type="button"
            className="seneca-all-tx__menu-button seneca-all-tx__bulk-wide"
            onClick={() => setPicking('tags')}
          >
            {tBulk.addTags}
            <ChevronDown size={16} aria-hidden />
          </button>
          <button
            type="button"
            className="seneca-all-tx__menu-button seneca-all-tx__bulk-wide"
            onClick={() => setPicking('comment')}
          >
            {tBulk.addComment}
          </button>
          <button
            type="button"
            className="seneca-all-tx__menu-button seneca-all-tx__bulk-wide"
            onClick={() => onSetExcluded([...selected], true)}
          >
            {tExcluded.toggle}
          </button>
          <button
            type="button"
            className="seneca-all-tx__menu-button seneca-all-tx__bulk-wide"
            onClick={() => onSetExcluded([...selected], false)}
          >
            {tExcluded.bulkInclude}
          </button>
          {cryptoIds.length > 0 ? (
            <>
              <button
                type="button"
                className="seneca-all-tx__menu-button seneca-all-tx__bulk-wide"
                onClick={() => count(true)}
              >
                {tFlow.toggle}
              </button>
              <button
                type="button"
                className="seneca-all-tx__menu-button seneca-all-tx__bulk-wide"
                onClick={() => count(false)}
              >
                {tFlow.bulkUncount}
              </button>
            </>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="seneca-all-tx__menu-button seneca-all-tx__bulk-narrow"
              >
                {tBulk.more}
                <ChevronDown size={16} aria-hidden />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => setPicking('tags')}>
                {tBulk.addTags}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setPicking('comment')}>
                {tBulk.addComment}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onSetExcluded([...selected], true)}>
                {tExcluded.toggle}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onSetExcluded([...selected], false)}>
                {tExcluded.bulkInclude}
              </DropdownMenuItem>
              {cryptoIds.length > 0 ? (
                <>
                  <DropdownMenuItem onClick={() => count(true)}>{tFlow.toggle}</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => count(false)}>
                    {tFlow.bulkUncount}
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ) : null}
      <StatementCategoryDrawer
        open={picking === 'category'}
        onClose={close}
        categories={categories}
        selectedCategoryId=""
        onSelect={categoryId => {
          close();
          if (categoryId) {
            onSetCategory([...selected], categoryId);
          }
        }}
      />
      <TagDrawer
        open={picking === 'tags'}
        onClose={close}
        value={tags}
        onChange={setTags}
        disabled={annotate.isPending}
        confirm={{ label: tBulk.addToSelected.value, onConfirm: () => void addTags() }}
      />
      <BulkCommentDrawer
        open={picking === 'comment'}
        onClose={close}
        onSubmit={addComment}
        saving={annotate.isPending}
      />
    </>
  );
}
