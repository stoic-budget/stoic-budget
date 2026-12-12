'use client';

import { CurrencyDrawer } from '@/app/components/receipts/components/CurrencyDrawer';
import { useCurrencyPickerState } from '@/app/hooks/useCurrencyPickerState';

/**
 * The currency of an import, picked from the currency drawer rather than typed:
 * a typed code could be anything, or erased.
 */
export function ImportCurrencyField({
  label,
  value,
  onChange,
}: {
  label: React.ReactNode;
  value: string;
  onChange: (code: string) => void;
}): React.JSX.Element {
  const picker = useCurrencyPickerState(value);
  const open = () => picker.setCurrencyDrawerOpen(true);

  return (
    <>
      <label className="seneca-iw__control">
        <span className="seneca-iw__label">{label}</span>
        <input
          className="seneca-iw__input"
          value={picker.selectedCurrencyItem?.label ?? value}
          readOnly
          aria-haspopup="dialog"
          style={{ cursor: 'pointer' }}
          onClick={open}
          onKeyDown={event => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              open();
            }
          }}
        />
      </label>
      <CurrencyDrawer
        isOpen={picker.currencyDrawerOpen}
        onClose={() => {
          picker.setCurrencySearch('');
          picker.setCurrencyDrawerOpen(false);
        }}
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
        // Above the dialog (MUI modal 1300), as in GoalItemDialog.
        zIndex={1400}
      />
    </>
  );
}
