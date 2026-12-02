import { visibleTagSql } from '../../common/utils/tag-privacy.util';
import { PRIVACY_VIEWER_PARAM } from '../../common/utils/transaction-privacy.util';

/**
 * Every (transaction_id, tag_id) pair of the workspace bound to `:workspaceId`
 * whose tag the viewer may see: the transaction's own tags, its statement's,
 * and those of a receipt attached to it (directly, or through the statement
 * its scan created). UNION drops the repeats, so a transaction counts once per
 * tag however it got it.
 *
 * `viewerParam` spells the viewer's member id in the calling query
 * (`:privacyViewerId` unless it says otherwise); bind it, NULL included, or
 * Postgres rejects the query. Another member's private tag is no pair at all.
 *
 * Only the tag side is scoped here; join the transactions with their own
 * filters (workspace, counted flows, dates, readable private rows) on
 * `transaction_id`.
 */
export function transactionTagPairsSql(viewerParam = `:${PRIVACY_VIEWER_PARAM}`): string {
  const tagJoin = `JOIN tags tg ON tg.id = %s AND tg.workspace_id = :workspaceId AND ${visibleTagSql('tg', viewerParam)}`;
  return `
  SELECT tt.transaction_id, tt.tag_id
    FROM transaction_tags tt
    ${tagJoin.replace('%s', 'tt.tag_id')}
  UNION
  SELECT tx.id, st.tag_id
    FROM transactions tx
    JOIN statement_tags st ON st.statement_id = tx.statement_id
    ${tagJoin.replace('%s', 'st.tag_id')}
   WHERE tx.workspace_id = :workspaceId
  UNION
  SELECT tx.id, rt.tag_id
    FROM transactions tx
    JOIN receipts r ON r.workspace_id = tx.workspace_id AND r.deleted_at IS NULL
     AND (r.transaction_id = tx.id OR (tx.statement_id IS NOT NULL AND r.statement_id = tx.statement_id))
    JOIN receipt_tags rt ON rt.receipt_id = r.id
    ${tagJoin.replace('%s', 'rt.tag_id')}
   WHERE tx.workspace_id = :workspaceId`;
}
