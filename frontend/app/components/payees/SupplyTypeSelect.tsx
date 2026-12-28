'use client';

import type React from 'react';
import { Select } from '@/app/components/ui/select';
import { EXTENSION_FEATURES } from '@/app/extensions/slots';
import { useIntlayer } from '@/app/i18n';

export type SupplyType = '' | 'goods' | 'services';

/**
 * Whether a payee sells goods or services. Only the German VAT advance return
 * of the paid edition reads it, so the open-source build does not ask.
 */
export function SupplyTypeSelect({
  value,
  onChange,
}: {
  value: SupplyType;
  onChange: (value: SupplyType) => void;
}): React.JSX.Element | null {
  const t = useIntlayer('payees');
  if (!EXTENSION_FEATURES.has('ustva')) return null;
  return (
    <Select
      size="small"
      value={value}
      displayEmpty
      aria-label={t.supplyTypeLabel.value}
      onChange={next => onChange(next as SupplyType)}
      options={[
        { value: '', label: t.supplyTypeUnset.value },
        { value: 'goods', label: t.supplyGoods.value },
        { value: 'services', label: t.supplyServices.value },
      ]}
      sx={{ flexBasis: '100%' }}
    />
  );
}
