export type SpendFlowGroupBy = 'category-merchant' | 'category-subcategory' | 'merchant' | 'tag';

export interface SpendFlowRow {
  categoryId: string | null;
  /** Lower-cased merchant key; null when the row has no counterparty. */
  merchantKey: string | null;
  merchantName: string | null;
  /** Positive, already in the workspace currency. */
  amount: number;
}

export interface SpendFlowCategory {
  id: string;
  name: string;
  parentId: string | null;
  color: string | null;
}

export type SpendFlowNodeKind = 'total' | 'category' | 'subcategory' | 'merchant' | 'tag' | 'other';

export interface SpendFlowNode {
  /** Unique: sankey links address nodes by name. */
  id: string;
  kind: SpendFlowNodeKind;
  /**
   * Null where the client supplies a localized label: the total, the
   * uncategorised bucket, a merchant without a name, spending booked on a
   * category itself rather than a subcategory, and rolled-up nodes.
   */
  name: string | null;
  amount: number;
  /** Fraction of the total, 0..1. */
  share: number;
  color: string | null;
  /** Set on rolled-up nodes only: how many merchants or categories they stand for. */
  mergedCount?: number;
  /** True when it holds spending in a currency with no rate: it is answered with no figure. */
  incomplete?: boolean;
}

export interface SpendFlow {
  total: number;
  nodes: SpendFlowNode[];
  links: Array<{ source: string; target: string; value: number }>;
}

/** The flow as answered: no figure for what holds a row with no rate. */
export interface RatedSpendFlow {
  total: number | null;
  nodes: Array<
    Omit<SpendFlowNode, 'amount' | 'share'> & { amount: number | null; share: number | null }
  >;
  links: Array<{ source: string; target: string; value: number | null }>;
}

export interface SpendFlowOptions {
  groupBy: SpendFlowGroupBy;
  /** Second-column nodes per category (merchants or subcategories). */
  merchantsPerCategory: number;
  maxCategories: number;
  /** Merchant nodes in the `merchant` shape. */
  maxMerchants: number;
  /**
   * Merchants below this fraction of the total join the category's "other"
   * node: a sliver of a node still needs a full two-line label's height.
   */
  minMerchantShare: number;
  /** The flow's currency, whose own digits its amounts are rounded to. */
  currency?: string;
}
