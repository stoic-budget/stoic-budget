import { HabitsCard } from './HabitsCard';
import { TaxesCard } from './TaxesCard';
import { WhatChangedCard } from './WhatChangedCard';

/** Cards that read nothing from the Overview's own data: its taxes, the viewer's habits and what moved against a usual month. */
export function optInSections() {
  return {
    taxes: <TaxesCard />,
    habits: <HabitsCard />,
    'what-changed': <WhatChangedCard />,
  };
}
