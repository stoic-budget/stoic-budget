import { roundToScale } from '../../common/utils/money.util';
import type { ValuedInvestmentFlow } from './investment-flows.service';

/** What moved in and out of one account; all unknown while one of its flows has no rate. */
export function accountFlowTotals(flows: ValuedInvestmentFlow[], accountId: string) {
  const own = flows.filter(flow => flow.accountId === accountId);
  if (own.some(flow => flow.unrated)) {
    return { contributed: null, withdrawn: null, income: null, netInvested: null };
  }
  const total = (kind: ValuedInvestmentFlow['kind']) =>
    own.reduce((sum, flow) => (flow.kind === kind ? sum + flow.value : sum), 0);
  const contributed = total('contribution');
  const withdrawn = total('withdrawal');
  return {
    contributed: roundToScale(contributed),
    withdrawn: roundToScale(withdrawn),
    income: roundToScale(total('income')),
    netInvested: roundToScale(contributed - withdrawn),
  };
}
