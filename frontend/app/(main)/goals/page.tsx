'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import { useState } from 'react';
import ConfirmModal from '@/app/components/ConfirmModal';
import { Plus } from '@/app/components/icons';
import { useQuickActions } from '@/app/components/mobile/quick-actions-store';
import { readFormAmount } from '@/app/components/ui/amount-text-field';
import { EmptyState } from '@/app/components/ui/EmptyState';
import { FlagLineIcon } from '@/app/components/ui/empty-state-icons';
import { LoadError } from '@/app/components/ui/load-error';
import { PageTitle } from '@/app/components/ui/page-title';
import { ReadOnlyHint } from '@/app/components/versions/ReadOnlyHint';
import { useWorkspace } from '@/app/contexts/WorkspaceContext';
import { useIntlayer, useLocale } from '@/app/i18n';
import { CompletedGoals } from './components/CompletedGoals';
import { ContributionDrawer } from './components/ContributionDrawer';
import { FinishingPurchaseDialog } from './components/FinishingPurchaseDialog';
import { GoalCard } from './components/GoalCard';
import { GoalCardSkeleton } from './components/GoalCardSkeleton';
import { GoalFormDrawer } from './components/GoalFormDrawer';
import { useFollowableAccounts } from './hooks/useFollowableAccounts';
import { EMPTY_GOAL_FORM, type Goal, type GoalFormData, useGoals } from './hooks/useGoals';
import { followsAccount } from './lib/goal-account';

export default function GoalsPage() {
  const t = useIntlayer('goalsPage');
  const { locale } = useLocale();
  const { currentWorkspace } = useWorkspace();
  const {
    goals,
    isPending,
    isFetching,
    error,
    saving,
    createGoal,
    updateGoal,
    deleteGoal,
    setCompleted,
    addContribution,
  } = useGoals({ saveFailed: t.saveFailed.value, coverFailed: t.coverFailed.value });
  const [deleting, setDeleting] = useState<Goal | null>(null);
  const [finishingId, setFinishingId] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Goal | null>(null);
  const [form, setForm] = useState<GoalFormData>(EMPTY_GOAL_FORM);
  const accounts = useFollowableAccounts(formOpen, editing?.account ?? null);

  const [contributing, setContributing] = useState<Goal | null>(null);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [contributionKey, setContributionKey] = useState('');

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_GOAL_FORM);
    setFormOpen(true);
  };
  useQuickActions([{ id: 'new-goal', label: t.newGoal.value, icon: Plus, run: openCreate }]);

  const openEdit = (goal: Goal) => {
    setEditing(goal);
    setForm({
      name: goal.name,
      targetAmount: goal.targetAmount,
      targetDate: goal.targetDate ?? '',
      walletId: goal.account?.id ?? null,
    });
    setFormOpen(true);
  };

  const saveGoal = async () => {
    const ok = editing ? await updateGoal(editing.id, form) : await createGoal(form);
    if (ok) {
      setFormOpen(false);
    }
  };

  const openContribution = (goal: Goal) => {
    setContributing(goal);
    setAmount('');
    setNote('');
    // Not crypto.randomUUID: it is missing on plain-http self-hosted instances.
    setContributionKey(`${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);
  };

  const saveContribution = async () => {
    if (!contributing) {
      return;
    }
    const ok = await addContribution(
      contributing.id,
      readFormAmount(amount, contributing.currency, true) ?? 0,
      note,
      contributionKey,
    );
    if (ok) {
      setContributing(null);
    }
  };

  const noGoals = !(isPending || error) && goals.length === 0;
  // Never closed by itself: a goal following an account drops back once the money is spent.
  const openGoals = goals.filter(goal => !goal.completedAt);
  const doneGoals = goals.filter(goal => goal.completedAt);
  // Not asked about a goal whose purchase was already linked by hand.
  const finishing = doneGoals.find(goal => goal.id === finishingId && !goal.purchase);
  const markDone = async (id: string) => {
    if (await setCompleted(id, true)) setFinishingId(id);
  };

  return (
    <Box
      component="main"
      sx={{ px: { xs: 2, md: 4 }, pt: 'var(--seneca-page-top, 24px)', pb: 3, width: '100%' }}
    >
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'flex-end',
          alignItems: 'center',
          gap: 2,
          mb: 3,
          flexWrap: 'wrap',
        }}
      >
        <PageTitle path="/goals" />
        {/* With no goals the empty state's own button is the one action on the page. */}
        {noGoals ? null : (
          <ReadOnlyHint>
            <Button variant="contained" className="seneca-bottom-bar-source" onClick={openCreate}>
              <Plus size={18} aria-hidden />
              {t.newGoal}
            </Button>
          </ReadOnlyHint>
        )}
      </Box>

      {isPending && (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {Array.from({ length: 4 }).map((_, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: static skeleton list
            <GoalCardSkeleton
              key={index}
              actions={
                <>
                  <Button size="small" variant="outlined" disabled>
                    {t.addContribution.value}
                  </Button>
                  <Button size="small" disabled>
                    {t.edit.value}
                  </Button>
                  <Button size="small" disabled>
                    {t.remove.value}
                  </Button>
                </>
              }
            />
          ))}
        </Box>
      )}

      {error && !isPending && <LoadError spacing={6}>{t.error}</LoadError>}

      {noGoals && (
        <EmptyState
          fill
          icon={<FlagLineIcon />}
          title={t.emptyTitle}
          description={t.emptyHint}
          action={
            <ReadOnlyHint>
              <Button variant="contained" onClick={openCreate}>
                {t.createGoal}
              </Button>
            </ReadOnlyHint>
          }
          hint={t.emptyExamples}
        />
      )}

      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          gap: 2,
          // Список остаётся на экране, пока мутация перезагружает цели.
          // Только при рефетче: первый запрос клиент уже шлёт при гидрации, а сервер — нет.
          opacity: isFetching && !isPending ? 0.6 : 1,
          transition: 'opacity 150ms ease',
        }}
      >
        {openGoals.map(goal => (
          <GoalCard
            key={goal.id}
            goal={goal}
            locale={locale}
            labels={{
              reached: t.reached.value,
              remaining: t.remaining.value,
              deadline: t.deadlineOn.value,
              deadlinePassed: t.deadlinePassed.value,
            }}
            actions={
              <>
                {/* A goal following an account fills itself; its card says so. */}
                {!followsAccount(goal) && (
                  <Button size="small" variant="outlined" onClick={() => openContribution(goal)}>
                    {t.addContribution}
                  </Button>
                )}
                {/* Once the money is there, marking it done is the next step. */}
                <Button
                  size="small"
                  variant={goal.isReached ? 'contained' : 'text'}
                  onClick={() => void markDone(goal.id)}
                >
                  {t.markDone}
                </Button>
                <Button size="small" onClick={() => openEdit(goal)}>
                  {t.edit}
                </Button>
                <Button size="small" color="error" onClick={() => setDeleting(goal)}>
                  {t.remove}
                </Button>
              </>
            }
          />
        ))}
      </Box>

      <CompletedGoals
        goals={doneGoals}
        locale={locale}
        labels={{
          section: t.completedSection.value,
          completedOn: t.completedOn.value,
          reopen: t.reopen.value,
        }}
        onReopen={goal => void setCompleted(goal.id, false)}
      />

      {finishing && (
        <FinishingPurchaseDialog goal={finishing} onClose={() => setFinishingId(null)} />
      )}

      <ConfirmModal
        isOpen={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          if (deleting) {
            void deleteGoal(deleting.id);
          }
          setDeleting(null);
        }}
        title={t.confirmDeleteTitle.value}
        message={`${deleting?.name ?? ''}: ${t.confirmDeleteMessage.value}`}
        confirmText={t.remove.value}
        cancelText={t.cancel.value}
        isDestructive
      />

      <GoalFormDrawer
        open={formOpen}
        title={editing ? t.edit.value : t.newGoal.value}
        form={form}
        currency={editing?.currency ?? currentWorkspace?.currency}
        saving={saving}
        currentCover={editing?.cover ?? null}
        accounts={accounts}
        labels={{
          name: t.nameLabel.value,
          target: t.targetLabel.value,
          date: t.dateLabel.value,
          save: t.save.value,
          cancel: t.cancel.value,
          cover: t.coverLabel.value,
          chooseCover: t.chooseCover.value,
          picker: {
            title: t.coverPickerTitle.value,
            presets: t.coverPresets.value,
            photos: t.coverPhotos.value,
            searchPlaceholder: t.coverSearchPlaceholder.value,
            search: t.coverSearch.value,
            noResults: t.coverNoResults.value,
            searchHint: t.coverSearchHint.value,
            licenceNote: t.coverLicenceNote.value,
            remove: t.coverRemove.value,
            close: t.close.value,
          },
        }}
        onChange={setForm}
        onClose={() => setFormOpen(false)}
        onSave={() => void saveGoal()}
      />

      <ContributionDrawer
        open={contributing !== null}
        title={contributing?.name ?? ''}
        amount={amount}
        currency={contributing?.currency}
        note={note}
        saving={saving}
        labels={{
          amount: t.amountLabel.value,
          note: t.noteLabel.value,
          save: t.save.value,
          cancel: t.cancel.value,
        }}
        onAmountChange={setAmount}
        onNoteChange={setNote}
        onClose={() => setContributing(null)}
        onSave={() => void saveContribution()}
      />
    </Box>
  );
}
