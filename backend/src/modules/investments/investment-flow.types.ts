/**
 * How a transaction linked to an investment account moved money:
 * - `contribution`: an expense paid into the account (a one-leg transfer);
 * - `withdrawal`: income taken out of it (also a one-leg transfer);
 * - `income`: a dividend or interest it paid out — real income, so it is
 *   not paired and stays in every income figure.
 */
export type InvestmentFlowKind = 'contribution' | 'withdrawal' | 'income';

export interface InvestmentFlow {
  accountId: string;
  date: string;
  /** Always positive, in `currency`; the kind says which way it went. */
  amount: number;
  currency: string;
  kind: InvestmentFlowKind;
  /** Read from the holdings' trades rather than from a linked bank row. */
  fromTrades?: boolean;
  /** Units (not cash) moved in or out: no bank row moves for them, so none speaks for them. */
  inKind?: boolean;
}

/** A flow with its amount in the workspace currency, at the rate of its own day. */
export interface ValuedInvestmentFlow extends InvestmentFlow {
  /** In the workspace currency; 0 when `unrated`. */
  value: number;
  /** No rate on its day: a total that includes it is unknown. */
  unrated?: boolean;
}
