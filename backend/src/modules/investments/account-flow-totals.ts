import { roundToScale } from '../../common/utils/money.util';
import type { MissingRate } from '../../contracts';
import { earliestMissing } from '../exchange-rates/missing-days';
import type { ValuedInvestmentFlow } from './investment-flows.service';

/** The currencies of the flows with no rate, each from the first day one needs it. */
export const unratedFlows = (flows: ValuedInvestmentFlow[]): MissingRate[] =>
  earliestMissing(
    flows
      .filter(flow => flow.unrated)
      .map(flow => ({ currency: flow.currency, firstDay: flow.date })),
  );

/** What moved in and out of one account; all unknown while one of its flows has no rate. */
export function accountFlowTotals(flows: ValuedInvestmentFlow[], accountId: string) {
  const own = flows.filter(flow => flow.accountId === accountId);
  const missing = unratedFlows(own);
  if (missing.length > 0) {
    return { contributed: null, withdrawn: null, income: null, netInvested: null, missing };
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
    missing,
  };
}
