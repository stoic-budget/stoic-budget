/**
 * The pairs figures need that do not lead into the workspace currency, or whose source currency no
 * row or holding of the workspace carries: a return in its jurisdiction's currency, an invoice paid
 * into an account in another currency, and a budget, goal or account kept in a currency of its own.
 * Each with the earliest day dated for it.
 */
export interface NeededPair {
  from: string;
  to: string;
  /** `YYYY-MM-DD`, or null for the first day any row carries `from`. */
  day: string | null;
}

/** Targets every row currency may have to be converted into. */
const TARGETS_SQL = `
  SELECT j.currency FROM workspaces w
    JOIN tax_jurisdictions j ON j.id = w.tax_jurisdiction_id WHERE w.id = $1
  UNION SELECT currency FROM budgets WHERE workspace_id = $1
  UNION SELECT currency FROM goals WHERE workspace_id = $1 AND deleted_at IS NULL
  UNION SELECT ledger_base_currency FROM workspaces WHERE id = $1 AND ledger_base_currency IS NOT NULL
`;

const PAIRS_SQL = `
  SELECT "from", "to", to_char(MIN(day), 'YYYY-MM-DD') AS "day" FROM (
    SELECT i.currency AS "from", t.currency AS "to", t.transaction_date AS day
      FROM payable_payments pp
      JOIN invoices i ON i.payable_id = pp.payable_id AND i.workspace_id = pp.workspace_id
      JOIN transactions t ON t.id = pp.transaction_id AND t.workspace_id = pp.workspace_id
      WHERE pp.workspace_id = $1
    UNION ALL SELECT t.currency, w.currency, t.transaction_date FROM transactions t
      JOIN wallets w ON w.id = t.wallet_id AND w.workspace_id = t.workspace_id
      WHERE t.workspace_id = $1 AND w.is_active
    UNION ALL SELECT gi.currency, g.currency, gi.created_at::date FROM goal_items gi
      JOIN goals g ON g.id = gi.goal_id AND g.workspace_id = $1 AND g.deleted_at IS NULL
    UNION ALL SELECT w.currency, g.currency, g.created_at::date FROM goals g
      JOIN wallets w ON w.id = g.wallet_id AND w.workspace_id = g.workspace_id
      WHERE g.workspace_id = $1 AND g.deleted_at IS NULL
    UNION ALL SELECT s.currency, b.currency, s.created_at::date FROM subscriptions s
      JOIN budgets b ON b.id = s.budget_id AND b.workspace_id = s.workspace_id
      WHERE s.workspace_id = $1 AND s.status = 'active'
  ) needed WHERE "from" IS NOT NULL AND "to" IS NOT NULL GROUP BY "from", "to"
`;

type Query = (sql: string, parameters: unknown[]) => Promise<any>;

export async function neededPairs(
  query: Query,
  workspaceId: string,
  /** The currencies rows and holdings carry, each with its first day. */
  carried: Array<{ currency: string; firstDay: string }>,
  workspaceCurrency: string,
  normalize: (code: string) => string,
): Promise<NeededPair[]> {
  const targets: Array<{ currency: string | null }> = await query(TARGETS_SQL, [workspaceId]);
  const explicit: Array<{ from: string; to: string; day: string }> = await query(PAIRS_SQL, [
    workspaceId,
  ]);
  const codeOf = (code: string | null) =>
    code?.trim() ? normalize(code.trim()) : workspaceCurrency;
  const found: NeededPair[] = explicit.map(pair => ({
    from: codeOf(pair.from),
    to: codeOf(pair.to),
    day: pair.day,
  }));
  const own = carried.some(item => item.currency === workspaceCurrency);
  for (const target of new Set(targets.map(row => codeOf(row.currency)))) {
    if (target === workspaceCurrency) continue;
    for (const { currency, firstDay } of carried) {
      found.push({ from: currency, to: target, day: firstDay });
    }
    if (!own) found.push({ from: workspaceCurrency, to: target, day: null });
  }
  // Each pair once, at its earliest day.
  const byPair = new Map<string, NeededPair>();
  for (const pair of found) {
    if (pair.from === pair.to) continue;
    const key = `${pair.from}>${pair.to}`;
    const known = byPair.get(key);
    if (!known || (pair.day && (!known.day || pair.day < known.day))) byPair.set(key, pair);
  }
  return [...byPair.values()];
}
