/** Error codes and English messages: documents. Gathered into ERR in ../app-error.ts. */
export const DOCUMENTS_ERRORS = {
  // ── categories ──────────────────────────────────────────────────────────
  CATEGORY_NAME_TAKEN: 'Category with this name already exists',
  CATEGORY_PARENT_NOT_FOUND: 'Parent category not found',
  CATEGORY_SYSTEM_READ_ONLY: 'Cannot modify system category',
  CATEGORY_OWN_PARENT: 'A category cannot be its own parent',
  CATEGORY_SYSTEM_UNDELETABLE: 'Cannot delete system category',
  CATEGORY_HAS_SUBCATEGORIES:
    '{{name}} has subcategories: {{names}}. Delete them or merge them into another category first.',
  CATEGORY_MERGE_INVALID:
    'These categories cannot be merged: pick another category of the same type, and choose what to do with budgets for the same period',
  // ── payees ──────────────────────────────────────────────────────────────
  PAYEE_NOT_FOUND: 'Payee not found',
  PAYEE_NAME_REQUIRED: 'A payee needs a name',
  PAYEE_NAME_TAKEN: 'Another payee already has this name',
  PAYEE_CATEGORY_REQUIRED: 'Pick the category this payee always gets',
  PAYEE_CATEGORY_NOT_FOUND: 'Category not found in this workspace',
  PAYEE_CATEGORY_NOT_PINNED: 'Pin a category on the payee first',
  PAYEE_ALIAS_NOT_FOUND: 'Alias not found',
  PAYEE_FLOW_RULE_NOT_ADDRESS:
    'Only a crypto address can count every transfer with it as income or spending',
  CRYPTO_ADDRESS_STARTS_COUNTING:
    'This address will start counting as income or spending. Past transfers that change: {{count}}',
  // ── storage ─────────────────────────────────────────────────────────────
  STORAGE_FILE_NOT_FOUND: 'File not found',
  STORAGE_TAG_NOT_FOUND: 'Tag not found',
  TAG_NAME_REQUIRED: 'A tag needs a name',
  TAG_NAME_TAKEN: 'A tag with this name already exists',
  TAG_PRIVATE_NEEDS_MEMBER: 'Only a member of the workspace can make a private tag',
  TAG_PRIVATE_NOT_SHARED_HERE:
    'A private tag cannot be used here: everyone in the workspace sees it',
  STORAGE_FOLDER_NOT_FOUND: 'Folder not found',
  STORAGE_FOLDER_NAME_EMPTY: 'Folder name cannot be empty',
  STORAGE_FOLDER_NAME_TAKEN: 'A folder with this name already exists',
  STORAGE_FILE_NOT_IN_TRASH: 'File is not in trash',
  STORAGE_FILE_IN_TRASH: 'File is in trash',
  STORAGE_VIEW_NOT_FOUND: 'View not found',
  STORAGE_FILE_DATA_UNAVAILABLE_VERSIONING: 'File data is unavailable for versioning',
  STORAGE_FILE_DATA_UNAVAILABLE_RESTORE: 'File data is unavailable for restore',
  STORAGE_FILE_HASH_MISMATCH: 'File hash mismatch',
  STORAGE_SHARED_LINK_NOT_FOUND: 'Shared link not found',
  STORAGE_SHARED_LINK_INACTIVE: 'Shared link is not active',
  STORAGE_SHARED_LINK_EXPIRED: 'Shared link has expired',
  STORAGE_SHARED_LINK_EXPIRY_PASSED: 'The end time of a shared link must be in the future',
  STORAGE_SHARED_LINK_AUTH_REQUIRED: 'Shared link requires authenticated access',
  STORAGE_PASSWORD_REQUIRED: 'Password required',
  STORAGE_PASSWORD_INVALID: 'Invalid password',
  STORAGE_USER_NOT_IN_WORKSPACE: 'User not found in this workspace',
  STORAGE_PERMISSION_EXISTS: 'Permission already exists for this user',
  STORAGE_PERMISSION_NOT_FOUND: 'Permission not found',
  STORAGE_ACCESS_DENIED: 'You do not have access to this file',
  STORAGE_PERMISSION_EXPIRED: 'Your permission has expired',
  STORAGE_ACTION_DENIED: 'You do not have permission to {{action}} this file',
  // ── transactions ────────────────────────────────────────────────────────
  TRANSACTION_NOT_FOUND: 'Transaction not found',
  TRANSACTION_IN_TRASH: 'Its document is in the trash: restore the document first',
  TRANSACTION_NOT_FOUND_ID: 'Transaction not found: {{id}}',
  TRANSACTION_CHANGE_NOT_UNDOABLE: 'This change can no longer be put back',
  TRANSACTION_SOME_NOT_FOUND: 'One or more transactions not found',
  TRANSACTION_MERGE_TOO_FEW: 'At least 2 transactions required for merge',
  TRANSACTION_ATTACHMENT_FILE_MISSING: 'Attachment file is missing from storage',
  TRANSACTION_ATTACHMENT_NOT_FOUND: 'Attachment not found',
  TRANSACTION_ATTACHMENT_TYPE_UNSUPPORTED: 'Only photos and PDF files can be attached',
  TRANSACTION_TAGS_NOT_FOUND: 'One or more tags do not exist in this workspace',
  TRANSACTION_BULK_UPDATE_FORMAT: 'Invalid bulk update format. Expected {items} or {ids, updates}',
  TRANSACTION_TAX_LOCKED_FIELDS:
    'Cannot change {{fields}} on a transaction that is part of a filed tax return. Reopen the return first.',
  TRANSACTION_ALREADY_SPLIT: 'Transaction is already part of a split',
  TRANSACTION_NOT_SPLIT: 'Transaction is not part of a split',
  TRANSACTION_SPLIT_DUPLICATE: 'Cannot split a transaction marked as a duplicate',
  TRANSACTION_SPLIT_PENDING: 'Cannot split a transaction the bank has not booked yet',
  TRANSACTION_SPLIT_LINKED:
    'A linked transaction cannot be split: unlink the transfer, reimbursement or investment first',
  TRANSACTION_SPLIT_SETTLES_BILL:
    'A crypto transaction that pays a bill cannot be split: unlink the bill first',
  TRANSACTION_SPLIT_ADJUSTMENT:
    'A balance adjustment cannot be split; delete it and check the balance again',
  TRANSACTION_SPLIT_TAX_LOCKED: 'Cannot split a transaction that is part of a filed tax return',
  TRANSACTION_SPLIT_NOT_POSITIVE: 'Cannot split a transaction without a positive amount',
  TRANSACTION_SPLIT_SUM_MISMATCH: 'Split parts must sum to {{total}}, received {{received}}',
  TRANSACTION_UNSPLIT_TAX_LOCKED:
    'Cannot unsplit a transaction whose parts are part of a filed tax return',
  TRANSACTION_UNSPLIT_DUPLICATE:
    'Cannot unsplit a group containing a transaction marked as a duplicate',
  TRANSACTION_UNSPLIT_PRIVATE_FILES:
    'A private part has files of its own that the merged row would show to others; its owner can remove them first',
  TRANSACTION_UNSPLIT_HIDES_FILES:
    'A part has files that the merged row, private to one member, would hide from everyone else; remove them or share that row first',
  TRANSACTION_UNSPLIT_MIXED_BUDGETS:
    'Before unsplitting, either leave every part out of budgets or count every part in them',
  TRANSACTION_UNSPLIT_MIXED_FLOWS:
    'Before unsplitting, either count every part as income or spending or none of them',
  TRANSACTION_TRANSFER_SAME_LEG: 'A transfer needs two different transactions',
  TRANSACTION_TRANSFER_SAME_DIRECTION: 'The two legs of a transfer must go in opposite directions',
  TRANSACTION_LEG_DUPLICATE: 'Transaction {{id}} is marked as a duplicate',
  TRANSACTION_LEG_PENDING: 'Transaction {{id}} is not booked by the bank yet',
  TRANSACTION_LEG_SPLIT: 'Transaction {{id}} is part of a split',
  TRANSACTION_LEG_TRANSFERRED: 'Transaction {{id}} is already part of a transfer',
  TRANSFER_FEE_NOT_APPLICABLE:
    'A fee can be booked only when the sent leg exceeds the received one by a small amount in the same currency',
  TRANSACTION_PAIRED_MEANWHILE: 'One of the transactions was paired in the meantime',
  TRANSACTION_TRANSFER_DIFFERENT_ASSET:
    'A coin moved between exchange and wallet can only be linked to a transfer of the same coin',
  TRANSACTION_NOT_TRANSFER: 'Transaction is not part of a transfer',
  TRANSACTION_ADJUSTMENT_CATEGORY:
    'A balance adjustment takes no category or tax mark: it is neither spending nor income',
  TRANSACTION_COUNTS_AS_FLOW_REFUSED:
    'Only a crypto transaction with an amount, not part of a transfer, can count as income or spending',
  TRANSACTION_OWN_MOVE_REFUSED:
    'Only an expense that is not part of a transfer can be marked as moved to an own account',
  TRANSACTION_UNLINK_ADJUSTMENT: 'A balance adjustment is not a transfer; delete it to undo it',
  TRANSACTION_REIMBURSEMENT_NOT_INCOMING: 'Only an incoming transaction can be a reimbursement',
  TRANSACTION_REIMBURSEMENT_SAME_LEG: 'A reimbursement needs two different transactions',
  TRANSACTION_REIMBURSEMENT_MUST_BE_INCOMING: 'The reimbursement must be an incoming transaction',
  TRANSACTION_REIMBURSEMENT_NOT_EXPENSE: 'A reimbursement can only pay back an expense',
  TRANSACTION_REIMBURSEMENT_OVER_COST: 'The repayments would add up to more than the expense cost',
  TRANSACTION_REIMBURSEMENT_LINKED_EDIT:
    'This transaction is linked to a repayment: unlink it first to change its amount, currency or type',
  TRANSACTION_ALREADY_REIMBURSES: 'This transaction already reimburses another one',
  TRANSACTION_NOT_REIMBURSEMENT: 'Transaction is not a reimbursement',
  // ── uploads (statements, receipts, parsing) ─────────────────────────────
  UPLOAD_NO_FILE: 'No file provided',
  UPLOAD_NO_FILES: 'No files provided',
  // ── statements & manual expenses ────────────────────────────────────────
  STATEMENT_UPLOAD_TOO_MANY_FILES: 'Maximum 2 files allowed',
  STATEMENT_SAMPLE_NOT_FOUND: 'Dropped sample not found',
  STATEMENT_TRANSACTION_DATE_INVALID: 'Transaction date is invalid',
  STATEMENT_IS_BROKER_REPORT:
    'This is a broker statement, not a bank statement: import it as trades in Investments',
  BROKER_STATEMENT_UNREADABLE:
    'This PDF is no broker statement we read: a Revolut account statement or profit and loss statement',
  STATEMENT_AMOUNT_REQUIRED: 'Either debit or credit amount is required',
  STATEMENT_FILE_RESTORE_UNAVAILABLE: 'File data is unavailable for restore',
  STATEMENT_MANUAL_IN_NOT_REREAD: 'A manual money-in entry cannot be read again',
  STATEMENT_SMS_NOT_REREAD: 'A bank text message has no file to read again',
  STATEMENT_FILE_DATA_UNAVAILABLE: 'File data not available',
  STATEMENT_THUMBNAIL_PDF_ONLY: 'Thumbnails are only available for PDF files',
  STATEMENT_THUMBNAIL_FAILED: 'Failed to generate thumbnail',
  STATEMENT_TEACH_PDF_ONLY: 'Only PDF statements can be taught',
  STATEMENT_TEACH_TAGS_MISSING: 'Mark the date, the description and at least one amount column',
  STATEMENT_TEACH_TEMPLATE_NOT_FOUND: 'This statement has no layout taught on it',
  PARSER_SUBMISSIONS_DISABLED: 'Sharing layouts with the project is turned off on this instance',
  PARSER_SUBMISSION_FAILED: 'The layout could not be sent to the project',
  EXPENSE_AMOUNT_INVALID: 'Amount must be a positive number',
  EXPENSE_MERCHANT_REQUIRED: 'Merchant is required',
  EXPENSE_CURRENCY_REQUIRED: 'Currency is required',
  EXPENSE_DATE_INVALID: 'Date is invalid',
  EXPENSE_CATEGORY_REQUIRED: 'Category is required',
  EXPENSE_CATEGORY_DISABLED: 'Category is disabled',
  EXPENSE_CATEGORY_NOT_EXPENSE: 'Category must be an expense category',
  EXPENSE_TAX_RATE_NOT_FOUND: 'Tax rate not found',
  EXPENSE_WALLET_CURRENCY_MISMATCH:
    'The account holds {{walletCurrency}}; the expense is in {{currency}}',
  // ── receipts ────────────────────────────────────────────────────────────
  RECEIPT_NOT_FOUND: 'Receipt not found',
  RECEIPT_NOT_IN_TRASH: 'Receipt is not in the trash',
  RECEIPT_EXPENSE_EXPIRED: 'The expense could not be put back: its history entry has expired.',
  RECEIPT_EXPENSE_PERIOD_FILED:
    'The expense is dated in a period that is already filed, so it was not put back.',
  RECEIPT_EXPENSE_UNDO_REFUSED:
    'The expense could not be put back: something it depended on is gone.',
  RECEIPT_ORIGINAL_NOT_FOUND: 'Original receipt not found',
  RECEIPT_SCAN_NO_FILES: 'No receipt files provided',
  RECEIPT_RESTORE_IN_PROGRESS: 'This receipt is being restored. Try again in a few minutes.',
  // The reason is the OCR / validation text recorded on the failed scan.
  RECEIPT_SCAN_FAILED: '{{reason}}',
  RECEIPT_SCAN_UNPROCESSABLE: 'Receipt scan could not be processed',
  RECEIPT_NO_TRANSACTION_TO_TAX: 'The receipt has no transaction to tax yet',
  RECEIPT_TAX_RATE_NOT_FOUND: 'Tax rate not found',
  RECEIPT_ATTACH_TARGET_NOT_FOUND: 'Transaction to attach to was not found',
  RECEIPT_TRANSACTION_TAKEN: 'Another receipt is already attached to that transaction',
  RECEIPT_MATCH_REMOVED:
    'The bank transaction this receipt matched was just removed. Approve the receipt again to book it',
  RECEIPT_ATTACH_TARGET_DUPLICATE:
    'That transaction is marked as a duplicate and counts nowhere: attach the receipt to the row it duplicates',
  RECEIPT_ATTACH_TARGET_TRANSFER:
    'That transaction is a transfer between your own accounts, not a payment a receipt documents',
  RECEIPT_ATTACH_TARGET_SPLIT_PART:
    'That transaction is one part of a split: undo the split to attach the receipt to the whole payment',
  RECEIPT_ATTACH_TARGET_OTHER_DIRECTION:
    'That transaction goes the other way from the receipt: one is money in, the other money out',
  RECEIPT_ATTACH_TARGET_PENDING:
    'That transaction is still pending at the bank and counts nowhere yet: attach the receipt once the bank books it',
  RECEIPT_ATTACH_TARGET_STATEMENT_READING:
    'That transaction is on a statement that is still being read and counts nowhere yet: attach the receipt once reading finishes',
  RECEIPT_ATTACH_TARGET_STATEMENT_FAILED:
    'That transaction is on a statement that could not be read and counts nowhere',
  RECEIPT_ATTACH_TARGET_STATEMENT_TRASHED:
    'That transaction is on a statement in the trash and counts nowhere: restore the statement first',
  RECEIPT_ATTACH_TARGET_NOT_COUNTED:
    "That transaction isn't counted in spending, so a receipt can't be attached to it",
  RECEIPT_SUGGESTION_STALE:
    "The suggested bank transaction can't take this receipt any more. Open the receipt to pick a bank row or book it as new",
  RECEIPT_SUGGESTION_PENDING:
    "The suggested bank transaction isn't booked by the bank yet. Approve this receipt once it is",
  RECEIPT_SUGGESTION_UNAVAILABLE:
    "This receipt's suggested match isn't available to you. Open the receipt to pick a bank row or book it as new",
  RECEIPT_ATTACHED_FIGURES_LOCKED:
    'This receipt is attached to a transaction already in your accounts: change its date, amount, currency or type on that transaction',
  RECEIPT_DATE_REQUIRED: 'Set the receipt date before approving it',
  RECEIPT_TRANSACTION_NOT_FOUND: 'Transaction not found',
  RECEIPT_SPLIT_ALREADY_SPLIT: 'The transaction is already split',
  RECEIPT_SPLIT_ONE_CATEGORY: 'All line items fall into one category',
  RECEIPT_SPLIT_NOT_APPROVED: 'Approve the receipt first so there is a transaction to split',
  RECEIPT_SPLIT_TOO_FEW_LINES: 'The receipt needs at least two line items',
  RECEIPT_SPLIT_STALE: 'The receipt lines changed; reload the split preview',
  RECEIPT_SPLIT_CATEGORY_UNKNOWN: 'Unknown category',
  // ── parsing & import sessions ───────────────────────────────────────────
  PARSING_NO_SHEETS: 'Spreadsheet has no sheets to parse',
  STATEMENT_REPLACE_REFUSED:
    'This statement cannot be replaced without losing work done on its rows. Keep it as it is, or move it to Trash and then import the file again.',
  STATEMENT_REPLACE_FEWER_ROWS:
    'The new reading has {{created}} rows and the old statement has {{held}}. Confirm the replacement to continue.',
  PARSING_UNSUPPORTED_EXTENSION:
    'Unsupported file extension: {{ext}}. Supported: PDF, CSV, XLSX/XLS, JPG, PNG',
  PARSING_STATEMENT_NOT_FOUND: 'Statement {{statementId}} not found',
  PARSING_PREVIEW_SESSION_MISSING: 'Import preview session missing for statement {{statementId}}',
  PARSING_NO_PREVIEW_TRANSACTIONS:
    'No preview transactions available for statement {{statementId}}',
  IMPORT_SESSION_NOT_FOUND: 'Import session not found',
  IMPORT_PREVIEW_SESSION_NOT_FOUND: 'Import preview session not found',
  // ── classification & review ─────────────────────────────────────────────
  CATEGORIZATION_RULE_NOT_FOUND: 'Categorization rule not found',
  CATEGORIZATION_RULE_PATTERN_INVALID: 'Invalid pattern: {{pattern}}',
  CATEGORIZATION_RULE_NO_CATEGORY: 'The rule sets nothing to apply to existing rows',
  CATEGORIZATION_RULE_CONDITION_INVALID: 'Invalid condition on {{field}}: {{value}}',
  CATEGORIZATION_RULE_ORDER_STALE: 'The rules changed meanwhile; reload the page and try again',
  CATEGORIZATION_RULE_GROUP_NOT_FOUND: 'Rule folder not found',
  CLASSIFICATION_TRANSACTION_NOT_FOUND: 'Transaction not found',
  REVIEW_DUPLICATE_NOT_FOUND: 'Suspected duplicate not found',
  // ── dashboard, budgets, goals ───────────────────────────────────────────
  BUDGET_ALREADY_EXISTS: 'Budget for this category with period "{{period}}" already exists',
  BUDGET_COVER_MISMATCH:
    'Only budgets of the same period and currency, with a period running now, can cover each other',
  BUDGET_COVER_NO_ROOM: 'The other budget has only {{room}} left this period',
  BUDGET_WINDOW_INVALID: 'Budget "endsOn" must not be earlier than "startsOn"',
  GOAL_COVER_ONE_SOURCE: 'Send exactly one of preset or photoId',
  GOAL_ACCOUNT_UNAVAILABLE:
    'A goal can follow only an active account of this workspace that is shared or yours',
  GOAL_FOLLOWS_ACCOUNT:
    "This goal follows an account: its progress is the account's balance, so it takes no contributions",
  GOAL_WITHDRAWAL_OVER_SAVED: 'A withdrawal cannot take out more than the goal has saved',
  GOAL_DEPOSIT_ALREADY_WITHDRAWN:
    'Withdrawals have already taken out the money this deposit put in. Remove them first',
  GOAL_CURRENCY_HAS_CONTRIBUTIONS:
    'This goal has contributions, so its currency cannot change. Remove them first',
  GOAL_CURRENCY_HAS_HIDDEN_CONTRIBUTIONS:
    'This goal still has contributions from a trashed statement or a duplicate row. The page does not list them, and its currency cannot change while they exist. Restore the statement, then remove them',
  // ── balance sheet ───────────────────────────────────────────────────────
  BALANCE_DATE_INVALID: 'Invalid date format',
  BALANCE_ACCOUNT_NOT_FOUND: 'Balance account not found',
  BALANCE_CASH_NOT_CLASSIFIABLE: 'Cash is always low risk and cannot be classified',
  BALANCE_SECTION_NO_CUSTOM_ACCOUNTS: 'This balance section does not accept custom accounts',
  BALANCE_SYSTEM_ACCOUNT_LOCKED: 'System accounts cannot be deleted',
  BALANCE_LINE_AUTO_CALCULATED: 'This balance line is auto-calculated and cannot be edited',
  BALANCE_PERSONAL_LAYOUT_HOME_ONLY: 'The personal layout is for a home workspace',
  BALANCE_HISTORY_EMPTY: 'No dated amounts were found in the file',
  BALANCE_HISTORY_COLUMNS_MISSING:
    'The file needs a date column and an amount column (date, amount)',
  BALANCE_NOT_PROPERTY: 'Only a real estate or vehicle line has property details',
  BALANCE_PROPERTY_DETAILS_INVALID: 'These details do not fit this kind of property',
  BALANCE_PROPERTY_DEBT_INVALID: 'Only a loan account or a debt line can be linked',
  BALANCE_PROPERTY_DEBT_TAKEN: 'This debt is already linked to another property',
} as const;
