import { roundToScale } from '../../common/utils/money.util';

/** A root of the category flow: its amount and what it is made of. */
interface Root {
  amount: number;
}

/** Refunds that left a whole root below zero lower the biggest roots, so the flow adds up to the net. */
export function netAcrossRoots<T extends Root>(roots: T[], net: number): T[] {
  const sum = roots.reduce((total, root) => total + root.amount, 0);
  let owed = sum - net;
  if (owed <= 1e-9) return roots;
  return roots
    .map(root => {
      const taken = Math.min(root.amount, Math.max(owed, 0));
      owed -= taken;
      return { ...root, amount: root.amount - taken };
    })
    .filter(root => root.amount > 0);
}

/** What the rows add up to, refunds taken off: the flow's total even when it has nothing to draw. */
export function netOf(rows: Array<{ amount: number }>): number {
  return roundToScale(rows.reduce((sum, row) => sum + row.amount, 0));
}
