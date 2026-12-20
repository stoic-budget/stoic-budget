'use client';

import type React from 'react';
import CustomDatePicker from '@/app/components/CustomDatePicker';

/**
 * A date of an issued invoice: shown, never changed here, so it looks it (#1396).
 * A draft changes its dates in the wizard.
 */
export function InvoiceDateField({
  label,
  value,
}: {
  label: React.ReactNode;
  value: string | null | undefined;
}): React.ReactElement {
  return <CustomDatePicker label={label} value={value} onChange={() => undefined} disabled />;
}
