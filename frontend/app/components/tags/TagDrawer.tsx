'use client';

import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronLeft, Lock, Plus, Search } from '@/app/components/icons';
import { Button } from '@/app/components/ui/button';
import { DrawerShell } from '@/app/components/ui/drawer-shell';
import { useTags } from '@/app/hooks/useTags';
import { useIntlayer, useLocale } from '@/app/i18n';
import type { StorageTag } from '@/app/lib/contracts';
import { TagFormDialog } from './TagFormDialog';
import { TagGlyph } from './TagGlyph';

type TagDrawerProps = {
  open: boolean;
  onClose: () => void;
  /** The tags the record carries now. */
  value: readonly StorageTag[];
  /** The complete new set; the caller saves it. */
  onChange: (next: StorageTag[]) => void;
  disabled?: boolean;
  /**
   * For picking tags to apply somewhere else (the selection bar): a button
   * beside "Create a new tag" that hands the picked set over. Without it every
   * click is saved by the caller at once.
   */
  confirm?: { label: string; onConfirm: () => void };
  /**
   * For records the whole workspace shares (a bill, a rule, a folder): the
   * viewer's private tags are not offered, and a new tag cannot be private.
   */
  sharedOnly?: boolean;
};

/**
 * The tags of one record in a right-hand drawer, laid out like the category
 * drawer: search, every tag of the workspace with the attached ones checked
 * (a click toggles one), and "Create a new tag" pinned under the list.
 */
export function TagDrawer({
  open,
  onClose,
  value,
  onChange,
  disabled,
  confirm,
  sharedOnly = false,
}: TagDrawerProps) {
  const t = useIntlayer('tagsPage');
  const { locale } = useLocale();
  const { data: allTags = [], isSuccess } = useTags();
  const [searchQuery, setSearchQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const selectedIds = new Set(value.map(tag => tag.id));

  useEffect(() => {
    if (!open) {
      setSearchQuery('');
    }
  }, [open]);

  const filteredTags = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase(locale);
    return (
      allTags
        .filter(tag => !(sharedOnly && tag.isPrivate))
        .filter(tag => !query || tag.name.toLocaleLowerCase(locale).includes(query))
        // The viewer's habits first: they are what a purchase is most often marked with.
        .sort(
          (a, b) =>
            Number(b.kind === 'habit') - Number(a.kind === 'habit') ||
            a.name.localeCompare(b.name, locale),
        )
    );
  }, [allTags, searchQuery, locale, sharedOnly]);

  const toggle = (tag: StorageTag): void => {
    onChange(
      selectedIds.has(tag.id)
        ? value.filter(other => other.id !== tag.id)
        : [
            ...value,
            {
              id: tag.id,
              name: tag.name,
              color: tag.color,
              isPrivate: tag.isPrivate,
              kind: tag.kind,
              icon: tag.icon,
            },
          ],
    );
  };

  const emptyText = (): string | null => {
    if (!isSuccess || filteredTags.length > 0) return null;
    return allTags.length === 0 ? t.emptyTitle.value : t.noMatches.value;
  };
  const empty = emptyText();

  return (
    <>
      <DrawerShell
        // The dialog takes the drawer's place; cancelling it comes back to the list.
        isOpen={open && !creating}
        onClose={onClose}
        position="right"
        width="sm"
        showCloseButton={false}
        className="bg-card border-l-0"
        title={
          <div className="seneca-payable-drawer__title-wrap">
            <button
              type="button"
              onClick={onClose}
              className="seneca-col-drawer__back-btn"
              aria-label={t.title.value}
            >
              <ChevronLeft size={20} />
            </button>
            <span style={{ fontSize: 18, fontWeight: 500 }}>{t.title.value}</span>
          </div>
        }
      >
        <div className="seneca-cat-drawer">
          <div className="seneca-cat-drawer__search">
            <label className="seneca-cat-drawer__search-label">
              <Search size={18} className="seneca-cat-drawer__search-icon" />
              <input
                type="text"
                value={searchQuery}
                onChange={event => setSearchQuery(event.target.value)}
                placeholder={t.searchPlaceholder.value}
                className="seneca-cat-drawer__search-input"
              />
            </label>
          </div>

          <div className="seneca-cat-drawer__list">
            <div>
              {empty ? (
                <div className="seneca-cat-drawer__no-results">{empty}</div>
              ) : (
                filteredTags.map(tag => {
                  const isSelected = selectedIds.has(tag.id);
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      disabled={disabled}
                      aria-pressed={isSelected}
                      onClick={() => toggle(tag)}
                      className={`seneca-cat-drawer__option${isSelected ? ' seneca-cat-drawer__option--selected' : ''}`}
                    >
                      <TagGlyph tag={tag} size={18} className="seneca-cat-drawer__option-icon" />
                      <span className="seneca-cat-drawer__option-name">{tag.name}</span>
                      {tag.isPrivate ? (
                        <Lock
                          size={14}
                          color="var(--text-muted)"
                          aria-label={t.privateBadge.value}
                        />
                      ) : null}
                      {isSelected ? <Check size={18} color="var(--primary)" aria-hidden /> : null}
                    </button>
                  );
                })
              )}
            </div>
          </div>
          <div
            className="seneca-cat-drawer__footer"
            style={
              confirm
                ? { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }
                : undefined
            }
          >
            <Button
              className="seneca-cat-drawer__create"
              variant="ghost"
              type="button"
              disabled={disabled}
              onClick={() => setCreating(true)}
            >
              <Plus size={18} aria-hidden />
              {t.createNew.value}
            </Button>
            {confirm ? (
              <Button
                type="button"
                disabled={disabled || value.length === 0}
                onClick={confirm.onConfirm}
              >
                {confirm.label}
              </Button>
            ) : null}
          </div>
        </div>
      </DrawerShell>
      {open && creating ? (
        <TagFormDialog
          open
          tag={null}
          allowPrivate={!sharedOnly}
          onClose={() => setCreating(false)}
          onCreated={({ id, name, color, isPrivate }) =>
            onChange([...value, { id, name, color, isPrivate }])
          }
        />
      ) : null}
    </>
  );
}
