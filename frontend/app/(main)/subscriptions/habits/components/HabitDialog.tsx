'use client';

import { Button } from '@mui/material';
import { useEffect, useId, useState } from 'react';
import { IconPicker } from '@/app/components/ui/icon-picker/IconPicker';
import { FULL_SCREEN_ON_PHONE, ModalShell } from '@/app/components/ui/modal-shell';
import { useIntlayer } from '@/app/i18n';
import type { Habit } from '@/app/lib/contracts';
import { iconComponentFor } from '@/app/lib/icons/icon-component';
import { iconName } from '@/app/lib/icons/icon-value';
import { HABIT_PRESETS } from '../habit-presets';

export interface HabitDraft {
  id?: string;
  name: string;
  icon: string | null;
}

/**
 * A new habit from one of the presets or in the person's own words, with an
 * icon found by search; or an existing one renamed, given another icon, or
 * deleted (the purchases stay).
 */
export function HabitDialog({
  open,
  habit,
  saving,
  onClose,
  onSave,
  onDelete,
}: {
  open: boolean;
  /** The habit to edit; null creates one. */
  habit: Pick<Habit, 'id' | 'name' | 'icon'> | null;
  saving: boolean;
  onClose: () => void;
  onSave: (draft: HabitDraft) => void;
  onDelete: (id: string) => void;
}) {
  const t = useIntlayer('habitsPage');
  const iconLabelId = useId();
  const [draft, setDraft] = useState<HabitDraft>({ name: '', icon: null });
  const [confirming, setConfirming] = useState(false);
  const named = draft.name.trim() !== '';

  // Every opening starts from the habit handed in, or a blank one.
  useEffect(() => {
    if (open) {
      setDraft(
        habit ? { id: habit.id, name: habit.name, icon: habit.icon } : { name: '', icon: null },
      );
      setConfirming(false);
    }
  }, [open, habit]);

  const save = () => {
    if (named && !saving) {
      onSave({ ...draft, name: draft.name.trim() });
    }
  };

  return (
    <ModalShell
      isOpen={open}
      onClose={onClose}
      size="sm"
      paperSx={{ maxWidth: 560, ...FULL_SCREEN_ON_PHONE }}
      title={
        <span style={{ fontWeight: 500 }}>{habit ? t.dialog.editTitle : t.dialog.createTitle}</span>
      }
      footer={
        <>
          {habit &&
            (confirming ? (
              <Button
                type="button"
                variant="text"
                onClick={() => onDelete(habit.id)}
                sx={{ color: 'var(--money-down)', mr: 'auto' }}
              >
                {t.dialog.delete}
              </Button>
            ) : (
              <Button
                type="button"
                variant="text"
                onClick={() => setConfirming(true)}
                sx={{ color: 'var(--text-muted)', mr: 'auto' }}
              >
                {t.dialog.delete}
              </Button>
            ))}
          <Button
            type="button"
            variant="text"
            onClick={onClose}
            sx={{ color: 'var(--text-muted)', fontWeight: 500 }}
          >
            {t.dialog.cancel}
          </Button>
          <Button
            type="button"
            variant={named ? 'contained' : 'outlined'}
            onClick={save}
            disabled={!named || saving}
          >
            {t.dialog.save}
          </Button>
        </>
      }
    >
      <form
        className="seneca-habit-dialog"
        onSubmit={event => {
          event.preventDefault();
          save();
        }}
      >
        {confirming && <p className="seneca-habit-dialog__confirm">{t.dialog.deleteConfirm}</p>}
        {!habit && (
          <fieldset className="seneca-habit-dialog__presets">
            <legend className="seneca-habit-dialog__label">{t.dialog.presetsLabel}</legend>
            {HABIT_PRESETS.map(preset => {
              const Icon = iconComponentFor(iconName(preset.icon) ?? 'tag');
              const name = t.presets[preset.key].value;
              const picked = draft.name === name && draft.icon === preset.icon;
              return (
                <button
                  key={preset.key}
                  type="button"
                  aria-pressed={picked}
                  onClick={() => setDraft({ name, icon: preset.icon })}
                >
                  <Icon size={20} aria-hidden />
                  <span>{name}</span>
                </button>
              );
            })}
          </fieldset>
        )}
        <div className="seneca-habit-dialog__field">
          <label htmlFor="habit-name" className="seneca-habit-dialog__label">
            {habit ? t.dialog.nameLabel : t.dialog.ownLabel}
          </label>
          <input
            id="habit-name"
            className="seneca-habit-dialog__input"
            maxLength={64}
            value={draft.name}
            placeholder={t.dialog.namePlaceholder.value}
            onChange={event => setDraft({ ...draft, name: event.target.value })}
          />
        </div>
        <div className="seneca-habit-dialog__field">
          <span id={iconLabelId} className="seneca-habit-dialog__label">
            {t.dialog.iconLabel}
          </span>
          <IconPicker
            labelledBy={iconLabelId}
            value={draft.icon}
            onChange={icon => setDraft({ ...draft, icon })}
          />
        </div>
      </form>
    </ModalShell>
  );
}
