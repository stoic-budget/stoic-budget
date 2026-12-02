import { HabitsCard } from './HabitsCard';
import { TaxesCard } from './TaxesCard';

/** Cards that read nothing from the Overview's own data: its taxes and the viewer's habits. */
export function optInSections() {
  return { taxes: <TaxesCard />, habits: <HabitsCard /> };
}
