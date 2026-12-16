import type { EntityManager } from 'typeorm';
import type { ItemVendor } from '../../contracts';
import { payeeLogoOf } from '../payees/payee-logo';

type Row = { transactionId: string; name: string; domain: string | null };

/**
 * Who each transaction paid, for a mark: its payee when someone gave that payee
 * a logo, else the subscription: the charge it was matched as, or the one its
 * payee is filed under. Callers
 * pass only ids the viewer may read; every table is held to the workspace.
 */
export async function vendorsOfTransactions(
  manager: EntityManager,
  workspaceId: string,
  transactionIds: string[],
): Promise<ItemVendor[]> {
  if (transactionIds.length === 0) {
    return [];
  }
  const chosen: Array<{
    transactionId: string;
    name: string;
    logoFile: string | null;
    website: string | null;
  }> = await manager.query(
    `SELECT t.id AS "transactionId", p.name, p.logo_file AS "logoFile", p.website
       FROM transactions t
       JOIN payees p ON p.id = t.payee_id AND p.workspace_id = $1
      WHERE t.workspace_id = $1 AND t.id = ANY($2::uuid[])
        AND (p.logo_file IS NOT NULL OR p.website IS NOT NULL)`,
    [workspaceId, transactionIds],
  );
  const withLogo = new Set(chosen.map(row => row.transactionId));
  const others = transactionIds.filter(id => !withLogo.has(id));
  const charged: Row[] = await manager.query(
    `SELECT DISTINCT ON (c.transaction_id)
            c.transaction_id AS "transactionId", s.vendor_name AS name, s.vendor_domain AS domain
       FROM subscription_charges c
       JOIN subscriptions s ON s.id = c.subscription_id AND s.workspace_id = $1
      WHERE c.workspace_id = $1 AND c.transaction_id = ANY($2::uuid[])
      ORDER BY c.transaction_id, c.charge_date DESC`,
    [workspaceId, others],
  );
  const found = new Set(charged.map(row => row.transactionId));
  const rest = others.filter(id => !found.has(id));
  const byPayee: Row[] =
    rest.length === 0
      ? []
      : await manager.query(
          `SELECT DISTINCT ON (t.id)
                  t.id AS "transactionId", s.vendor_name AS name, s.vendor_domain AS domain
             FROM transactions t
             JOIN subscription_payees sp ON sp.payee_id = t.payee_id AND sp.workspace_id = $1
             JOIN subscriptions s ON s.id = sp.subscription_id AND s.workspace_id = $1
            WHERE t.workspace_id = $1 AND t.id = ANY($2::uuid[])
            ORDER BY t.id, (s.status = 'active') DESC, s.updated_at DESC`,
          [workspaceId, rest],
        );
  return [
    ...chosen.map(row => ({
      subjectId: row.transactionId,
      name: row.name,
      domain: null,
      ...payeeLogoOf(row),
    })),
    ...[...charged, ...byPayee].map(row => ({
      subjectId: row.transactionId,
      name: row.name,
      domain: row.domain,
      logoUrl: null,
      website: null,
    })),
  ];
}
