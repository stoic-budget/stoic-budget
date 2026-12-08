'use client';

import { Button } from '@mui/material';
import { useState } from 'react';
import { MissingRatesBanner } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { Plus } from '@/app/components/icons';
import { EmptyState } from '@/app/components/ui/EmptyState';
import { LoadError } from '@/app/components/ui/load-error';
import { useIntlayer } from '@/app/i18n';
import { Repeat } from '@/app/lib/category-line-icons';
import type { Habit } from '@/app/lib/contracts';
import { habitCurrenciesWithoutRate } from '../habit-missing';
import { useHabitActions, useHabits } from '../hooks/useHabits';
import { HabitCard } from './HabitCard';
import { HabitDialog } from './HabitDialog';

/** The viewer's habits as cards, and the dialog to add or edit one. */
export function HabitsContent() {
  const t = useIntlayer('habitsPage');
  const habits = useHabits();
  const { save, remove, forget } = useHabitActions();
  const [dialog, setDialog] = useState<{ open: boolean; habit: Habit | null }>({
    open: false,
    habit: null,
  });
  const close = () => setDialog({ open: false, habit: null });
  const list = habits.data ?? [];

  return (
    <section className="seneca-habits">
      <div className="seneca-habits__bar">
        <p className="seneca-habits__intro">{t.intro}</p>
        <Button
          type="button"
          size="small"
          variant="contained"
          onClick={() => setDialog({ open: true, habit: null })}
        >
          <Plus size={18} aria-hidden />
          {t.add}
        </Button>
      </div>

      {habits.isError && <LoadError>{t.toasts.failed}</LoadError>}
      {habits.isPending && (
        <div className="seneca-habits__grid" aria-busy="true">
          {[0, 1, 2].map(index => (
            <div key={index} className="seneca-habit seneca-habit--loading" />
          ))}
        </div>
      )}
      {habits.isSuccess && list.length === 0 && (
        <EmptyState
          icon={<Repeat size={28} />}
          title={t.emptyTitle}
          description={t.emptyDescription}
          action={
            <Button
              type="button"
              variant="contained"
              onClick={() => setDialog({ open: true, habit: null })}
            >
              {t.add}
            </Button>
          }
        />
      )}
      <MissingRatesBanner currencies={[]} notCounted={habitCurrenciesWithoutRate(list)} />
      {list.length > 0 && (
        <div className="seneca-habits__grid">
          {list.map(habit => (
            <HabitCard
              key={habit.id}
              habit={habit}
              onEdit={() => setDialog({ open: true, habit })}
              onForget={payee => forget.mutate({ id: habit.id, payeeId: payee.id })}
            />
          ))}
        </div>
      )}

      <HabitDialog
        open={dialog.open}
        habit={dialog.habit}
        saving={save.isPending}
        onClose={close}
        onSave={draft => save.mutate(draft, { onSuccess: close })}
        onDelete={id => remove.mutate(id, { onSuccess: close })}
      />
    </section>
  );
}
