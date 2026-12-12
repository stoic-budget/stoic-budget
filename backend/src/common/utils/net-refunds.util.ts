/**
 * Refunds come back negative. A flow (a sankey) cannot draw a negative link, so a refund lowers the
 * largest entries it can (a returned jacket takes off what was spent at the biggest merchant),
 * which keeps the parts adding up to the net total. Entries left at nothing are dropped.
 */
export function netRefunds<T extends { amount: number }>(items: T[]): T[] {
  let owed = -items.reduce((sum, item) => sum + Math.min(item.amount, 0), 0);
  const kept = items
    .filter(item => item.amount > 0)
    .map(item => ({ ...item }))
    .sort((a, b) => b.amount - a.amount);
  for (const item of kept) {
    if (owed <= 0) break;
    const taken = Math.min(item.amount, owed);
    item.amount -= taken;
    owed -= taken;
  }
  return kept.filter(item => item.amount > 0);
}
