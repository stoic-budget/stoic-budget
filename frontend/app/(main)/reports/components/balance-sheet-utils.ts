import type { BalanceAccountNode } from './BalanceAccountRow';

export type BalanceLabels = Record<string, { value?: string } | undefined>;

export type BalanceSheetResponse = {
  date: string;
  currency: string;
  assets: { total: number; sections: BalanceAccountNode[] };
  liabilities: { total: number; sections: BalanceAccountNode[] };
  difference: number;
  isBalanced: boolean;
};

export type BalanceExportFormat = 'excel' | 'pdf';

export const toDateInputValue = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const sortedByPosition = (nodes: BalanceAccountNode[]): BalanceAccountNode[] => {
  const indexed = nodes.map((node, i) => ({ node, pos: node.position, i }));
  indexed.sort((x, y) => x.pos - y.pos || x.i - y.i);
  return indexed.map(entry => entry.node);
};
