import { readablePrivateSql } from '../../common/utils/transaction-privacy.util';

/**
 * Which documents are a subscription's receipts, as conditions for the two
 * queries of the documents list. Both read the viewer's member id from
 * `:privacyViewerId`: another member's private payment says nothing here.
 */

/** The row aliased `payment` is a subscription's payment nobody refused as one. */
const SUBSCRIPTION_PAYMENT_SQL = `${readablePrivateSql('payment')} AND EXISTS (
  SELECT 1 FROM subscription_charges charge
   WHERE charge.transaction_id = payment.id
     AND charge.workspace_id = payment.workspace_id
     AND NOT EXISTS (
       SELECT 1 FROM subscription_match_rejections rejected
        WHERE rejected.subscription_id = charge.subscription_id
          AND rejected.workspace_id = charge.workspace_id
          AND rejected.transaction_id = payment.id))`;

/**
 * For a query over receipts aliased `receipt`. The payment is the row the
 * receipt was approved onto or, before that, the row its own scan made. A bank
 * statement uploaded through the scan holds unrelated rows and never counts.
 */
export const SUBSCRIPTION_RECEIPT_SQL = `EXISTS (
  SELECT 1 FROM transactions payment
   WHERE payment.workspace_id = receipt.workspace_id
     AND (payment.id = receipt.transaction_id
       OR (receipt.transaction_id IS NULL AND payment.statement_id = (
         SELECT scan.id FROM statements scan
          WHERE scan.id = receipt.statement_id
            AND scan.workspace_id = receipt.workspace_id
            AND scan.parsing_details->>'detectedBy' = 'receipt-scan')))
     AND ${SUBSCRIPTION_PAYMENT_SQL})`;

/** For a query over statements aliased `statement`: an expense entered by hand, with a file. */
export const SUBSCRIPTION_EXPENSE_SQL = `(
  statement.parsing_details->'importPreview'->>'source' = 'manual-expense'
  AND COALESCE(statement.parsing_details->'importPreview'->>'attachments', '0') <> '0'
  AND EXISTS (
    SELECT 1 FROM transactions payment
     WHERE payment.workspace_id = statement.workspace_id
       AND payment.statement_id = statement.id
       AND ${SUBSCRIPTION_PAYMENT_SQL}))`;
