import type { InvestmentFlow, InvestmentFlowKind } from './investment-flow.types';

/**
 * Trade flows of a kind the account's linked bank rows do not already speak
 * for. A buy whose cash leg is also linked as a contribution would otherwise
 * count twice; an account whose contributions are linked keeps them, and its
 * trades only say how much of what it holds. Units moved in or out always count.
 */
export function withoutLinked(
  trades: InvestmentFlow[],
  linked: InvestmentFlow[],
): InvestmentFlow[] {
  const key = (flow: InvestmentFlow) => `${flow.accountId}|${movement(flow.kind)}`;
  const spoken = new Set(linked.map(key));
  return trades.filter(flow => flow.inKind || !spoken.has(key(flow)));
}

/** Contributions and withdrawals are one question (money moved), income another. */
function movement(kind: InvestmentFlowKind): 'moved' | 'income' {
  return kind === 'income' ? 'income' : 'moved';
}
