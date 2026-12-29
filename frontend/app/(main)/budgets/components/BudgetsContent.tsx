'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Skeleton from '@mui/material/Skeleton';
import NextLink from 'next/link';
import { useEffect } from 'react';
import { Pencil, Plus, Trash2 } from '@/app/components/icons';
import { ImportFromFileButton } from '@/app/components/import-wizard/ImportFromFileButton';
import { useQuickActions } from '@/app/components/mobile/quick-actions-store';
import { EmptyState } from '@/app/components/ui/EmptyState';
import { PiggyLineIcon } from '@/app/components/ui/empty-state-icons';
import { LoadError } from '@/app/components/ui/load-error';
import { PageTitle } from '@/app/components/ui/page-title';
import { ReadOnlyHint } from '@/app/components/versions/ReadOnlyHint';
import { usePermissions } from '@/app/hooks/usePermissions';
import { useIntlayer } from '@/app/i18n';
import { tokens } from '@/lib/theme-tokens';
import type { BudgetFormData, BudgetItem } from '../hooks/useBudgetsPage';
import { useStoicBalance } from '../hooks/useStoicBalance';
import { BudgetCard } from './BudgetCard';
import { BudgetFormDrawer } from './BudgetFormDrawer';
import { BudgetIncomeLine } from './BudgetIncomeLine';
import { BudgetPlanStreak } from './BudgetPlanStreak';
import { StoicBalance } from './StoicBalance';
import { StoicBalanceFold } from './StoicBalanceFold';

/** Anchor of the budget list; the dashboard's "View all" links to `/budgets#budget-list`. */
export const BUDGET_LIST_ID = 'budget-list';

function BudgetCardSkeleton(): React.JSX.Element {
  return (
    <Box
      sx={{
        p: 2.5,
        borderRadius: tokens.radius.lg,
        border: '1px solid',
        borderColor: 'divider',
        bgcolor: 'background.paper',
      }}
    >
      <Box
        sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', mb: 1.5 }}
      >
        <Box>
          <Skeleton variant="text" width={140} height={28} />
          <Skeleton variant="text" width={180} height={20} />
        </Box>
        <Box sx={{ display: 'flex', gap: 0.5 }}>
          <IconButton size="small" disabled>
            <Pencil size={16} />
          </IconButton>
          <IconButton size="small" disabled>
            <Trash2 size={16} />
          </IconButton>
        </Box>
      </Box>
      <Skeleton variant="rounded" height={6} sx={{ borderRadius: tokens.radius.full, mb: 1 }} />
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Skeleton variant="text" width={120} height={20} />
        <Skeleton variant="text" width={40} height={20} />
      </Box>
    </Box>
  );
}

interface BudgetsContentProps {
  budgets: BudgetItem[];
  isCurrentPeriod: boolean;
  isPending: boolean;
  isFetching: boolean;
  error: string | null;
  dialogOpen: boolean;
  editingBudget: BudgetItem | null;
  formData: BudgetFormData;
  saving: boolean;
  setFormData: (data: BudgetFormData) => void;
  openCreate: (categoryId?: string) => void;
  refresh: () => void;
  openEdit: (budget: BudgetItem) => void;
  closeDialog: () => void;
  handleSave: () => void;
  handleDelete: (id: string) => void;
}

export function BudgetsContent({
  budgets,
  isCurrentPeriod,
  isPending,
  isFetching,
  error,
  dialogOpen,
  editingBudget,
  formData,
  saving,
  setFormData,
  openCreate,
  refresh,
  openEdit,
  closeDialog,
  handleSave,
  handleDelete,
}: BudgetsContentProps) {
  const t = useIntlayer('budgetsPage');
  const { hasPermission } = usePermissions();
  const { balance } = useStoicBalance();
  useQuickActions([
    { id: 'new-budget', label: t.newBudget.value, icon: Plus, run: () => openCreate() },
  ]);
  const classOf = new Map(
    (balance?.categories ?? []).map(category => [category.id, category.stoicClass]),
  );
  const listReady = !(isPending || error) && budgets.length > 0;
  const noBudgets = !(isPending || error) && budgets.length === 0;
  // The browser's own jump to the anchor fires before the list has loaded,
  // so the scroll waits for the cards to render.
  useEffect(() => {
    if (listReady && window.location.hash === `#${BUDGET_LIST_ID}`) {
      document
        .getElementById(BUDGET_LIST_ID)
        ?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  }, [listReady]);
  return (
    <Box sx={{ px: { xs: 2, md: 4 }, pt: 'var(--seneca-page-top, 24px)', pb: 3, width: '100%' }}>
      <Box
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: { xs: 'flex-start', md: 'flex-end' },
          alignItems: 'center',
          gap: 2,
          mb: 3,
          '& > .seneca-page-title': { flexBasis: 200 },
        }}
      >
        <PageTitle path="/budgets" />
        <Box
          sx={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'flex-end',
            gap: 1.5,
            ml: { xs: -1, md: 0 },
          }}
        >
          {/* Budgets can fund a goal, so the goals page is reached from here. */}
          {/* Secondary ways in are links; the page keeps one filled button. */}
          {hasPermission('goal.view') && (
            <Button variant="text" component={NextLink} href="/goals">
              {t.savingsGoals}
            </Button>
          )}
          <ImportFromFileButton
            target="budgets"
            onImported={refresh}
            renderTrigger={(open, label) => (
              <Button variant="text" onClick={open}>
                {label}
              </Button>
            )}
          />
          {/* With no budgets the empty state's button leads; this one steps back. */}
          <ReadOnlyHint>
            <Button
              variant={noBudgets ? 'text' : 'contained'}
              className="seneca-bottom-bar-source"
              onClick={() => openCreate()}
            >
              <Plus size={18} aria-hidden />
              {t.newBudget}
            </Button>
          </ReadOnlyHint>
        </Box>
      </Box>

      {/* The list answers "can I still spend on this?", so it comes first. */}
      {noBudgets ? null : <BudgetPlanStreak />}

      {isPending && (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {Array.from({ length: 5 }).map((_, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: static skeleton list
            <BudgetCardSkeleton key={index} />
          ))}
        </Box>
      )}

      {error && !isPending && <LoadError spacing={4}>{error}</LoadError>}

      {noBudgets && (
        <>
          <EmptyState
            icon={<PiggyLineIcon />}
            title={t.emptyTitle}
            description={t.emptyDescription}
            action={
              <ReadOnlyHint>
                <Button variant="contained" onClick={() => openCreate()}>
                  {t.createFirst}
                </Button>
              </ReadOnlyHint>
            }
          />
          <StoicBalance />
        </>
      )}

      {listReady && isCurrentPeriod && <BudgetIncomeLine budgets={budgets} />}

      {listReady && (
        // Удаление и сохранение перезагружают список в фоне, не гася карточки.
        <Box
          id={BUDGET_LIST_ID}
          sx={{
            scrollMarginTop: 16,
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
            opacity: isFetching ? 0.6 : 1,
            transition: 'opacity 150ms ease',
          }}
        >
          {budgets.map(budget => (
            <BudgetCard
              key={budget.id}
              budget={budget}
              showPerDay={isCurrentPeriod}
              peers={budgets}
              stoicClass={classOf.get(budget.categoryId) ?? null}
              onEdit={openEdit}
              onDelete={handleDelete}
            />
          ))}
        </Box>
      )}

      {/* Folded below the list; without a budget the invitation to make one leads. */}
      {listReady && <StoicBalanceFold />}

      <BudgetFormDrawer
        open={dialogOpen}
        editing={editingBudget}
        formData={formData}
        saving={saving}
        onFormChange={setFormData}
        onSave={handleSave}
        onClose={closeDialog}
      />
    </Box>
  );
}
