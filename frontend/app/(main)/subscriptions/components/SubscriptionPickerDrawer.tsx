'use client';

import { TextField } from '@mui/material';
import type React from 'react';
import { useMemo, useState } from 'react';
import { ChevronLeft } from '@/app/components/icons';
import { DrawerShell } from '@/app/components/ui/drawer-shell';
import { VendorIcon } from '@/app/components/VendorIcon';
import { useIntlayer } from '@/app/i18n';
import { formatStoredDateWithOptions, formatWholeNumber } from '@/app/lib/user-format-store';
import type { SubscriptionItem } from '../hooks/useSubscriptionsPage';

interface SubscriptionPickerDrawerProps {
  open: boolean;
  onClose: () => void;
  /** What picking one does, in one sentence. */
  hint: React.ReactNode;
  subscriptions: SubscriptionItem[];
  loading: boolean;
  /** A merge is on its way: nothing more to pick. */
  busy: boolean;
  /** Subscriptions of a like name are listed first. */
  vendorName: string;
  onPick: (subscription: SubscriptionItem) => void;
}

const sameName = (vendorName: string, name: string): boolean => {
  const a = vendorName.trim().toLowerCase();
  const b = name.trim().toLowerCase();
  return a.length > 0 && (a.includes(b) || b.includes(a));
};

/** The smaller drawer that lists the subscriptions already kept, by icon and name, to merge with. */
export function SubscriptionPickerDrawer({
  open,
  onClose,
  hint,
  subscriptions,
  loading,
  busy,
  vendorName,
  onPick,
}: SubscriptionPickerDrawerProps): React.JSX.Element {
  const t = useIntlayer('mergeIntoSubscription');
  const page = useIntlayer('subscriptionsPage');
  const [search, setSearch] = useState('');

  const choices = useMemo(() => {
    const query = search.trim().toLowerCase();
    return subscriptions
      .filter(sub => sub.status !== 'cancelled')
      .filter(sub => !query || sub.vendorName.toLowerCase().includes(query))
      .sort(
        (a, b) =>
          Number(sameName(vendorName, b.vendorName)) - Number(sameName(vendorName, a.vendorName)) ||
          a.vendorName.localeCompare(b.vendorName),
      );
  }, [subscriptions, search, vendorName]);

  return (
    <DrawerShell
      isOpen={open}
      onClose={onClose}
      position="right"
      width="sm"
      showCloseButton={false}
      title={
        <div className="seneca-payable-drawer__title-wrap">
          <button
            type="button"
            onClick={onClose}
            className="seneca-payable-drawer__back-btn"
            aria-label={page.cancel.value}
          >
            <ChevronLeft size={20} />
          </button>
          <span style={{ fontSize: 15, fontWeight: 500, color: 'var(--foreground)' }}>
            {t.title}
          </span>
        </div>
      }
    >
      <div className="seneca-merge-subscription">
        <p className="seneca-merge-subscription__hint">{hint}</p>
        <TextField
          size="small"
          fullWidth
          placeholder={t.search.value}
          value={search}
          onChange={event => setSearch(event.target.value)}
        />
        {!loading && choices.length === 0 && (
          <p className="seneca-merge-subscription__hint">{t.empty}</p>
        )}
        <ul className="seneca-merge-subscription__list">
          {choices.map(sub => (
            <li key={sub.id}>
              <button
                type="button"
                className="seneca-merge-subscription__row"
                disabled={busy}
                onClick={() => onPick(sub)}
              >
                <VendorIcon vendorName={sub.vendorName} vendorDomain={sub.vendorDomain} size={28} />
                <span className="seneca-merge-subscription__name">{sub.vendorName}</span>
                <span className="seneca-merge-subscription__meta">
                  {formatWholeNumber(sub.amount)} {sub.currency} · {page[sub.frequency]}
                  {sub.nextChargeDate
                    ? ` · ${formatStoredDateWithOptions(sub.nextChargeDate, { day: 'numeric', month: 'short' })}`
                    : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </DrawerShell>
  );
}
