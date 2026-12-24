import type { TaxReturnLine } from '@/app/(main)/reports/components/tax-return.helpers';
import type { VatFilingSettings } from '@/app/lib/contracts';
import type { ContractInput } from '@/app/lib/query-fn-schema';

/**
 * Places in core pages where a paid edition shows its own part, and what each
 * place hands it. The open-source build renders nothing in any of them (see
 * `slots.tsx`). This file is not replaced by a paid build, so both sides agree
 * on the props.
 */
export interface ExtensionSlotProps {
  /** Reports → Tax return, under the period picker. */
  'tax-return.top': Record<never, never>;
  /** Reports → Tax return, under the filing buttons of the picked period. */
  'tax-return.period': {
    period: { periodStart: string; periodEnd: string };
    lines: TaxReturnLine[];
  };
  /** Reports → Tax year, above the year's figures. */
  'tax-year.top': Record<never, never>;
  /** Reports → Tax year, after the tax pack. */
  'tax-year.bottom': { year: number };
  /** Workspace → Tax, next to the VAT filing frequency of a registered business. */
  'tax-settings.vat-filing': {
    filing: VatFilingSettings;
    saving: boolean;
    save: (body: ContractInput<'SetVatFilingBody'>) => void;
  };
}

export type ExtensionSlotName = keyof ExtensionSlotProps;

/** `<ExtensionSlot name="…" …props />`: the name picks the props. */
export type ExtensionSlotElement = {
  [K in ExtensionSlotName]: { name: K } & ExtensionSlotProps[K];
}[ExtensionSlotName];

/**
 * Parts of a paid edition that core screens have to know about, to show a
 * switch or an option only when something stands behind it.
 */
export type ExtensionFeature = 'tax-deadlines' | 'tax-threshold' | 'ustva';
