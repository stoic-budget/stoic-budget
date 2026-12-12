'use client';

import type React from 'react';
import { CurrencyDrawer } from '@/app/components/receipts/components/CurrencyDrawer';
import { useCurrencyPickerState } from '@/app/hooks/useCurrencyPickerState';

interface CurrencyFieldOptions {
  value: string;
  onChange: (code: string) => void;
  disabled?: boolean;
  /** An extra "no currency" row, for a field where empty is a valid choice. */
  noneLabel?: string;
}

/**
 * A currency field that is picked from the currency drawer rather than typed: a
 * typed code could be anything, or erased. Spread `inputProps` on the input,
 * show `display` in it and render `drawer` beside it.
 */
export function useCurrencyField({ value, onChange, disabled, noneLabel }: CurrencyFieldOptions) {
  const picker = useCurrencyPickerState(value);
  const open = () => {
    if (!disabled) {
      picker.setCurrencyDrawerOpen(true);
    }
  };
  const close = () => {
    picker.setCurrencySearch('');
    picker.setCurrencyDrawerOpen(false);
  };

  return {
    display: picker.selectedCurrencyItem?.label ?? (value || (noneLabel ?? '')),
    inputProps: {
      readOnly: true,
      'aria-haspopup': 'dialog' as const,
      style: { cursor: disabled ? 'default' : 'pointer' },
      onClick: open,
      onKeyDown: (event: React.KeyboardEvent) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          open();
        }
      },
    },
    drawer: (
      <CurrencyDrawer
        isOpen={picker.currencyDrawerOpen}
        onClose={close}
        currencySearch={picker.currencySearch}
        setCurrencySearch={picker.setCurrencySearch}
        selectedCurrencyItem={picker.selectedCurrencyItem}
        selectedMatchesSearch={picker.selectedMatchesSearch}
        currencyQuery={picker.currencyQuery}
        recentCurrencyItems={picker.recentCurrencyItems}
        allCurrencyItems={picker.allCurrencyItems}
        handleSelectCurrency={code => {
          onChange(code);
          picker.pushRecentCurrency(code);
        }}
        noneOption={
          noneLabel
            ? {
                label: noneLabel,
                selected: !value,
                onSelect: () => {
                  onChange('');
                  close();
                },
              }
            : undefined
        }
        // Above a dialog or another drawer (MUI modal 1300).
        zIndex={1400}
      />
    ),
  };
}
