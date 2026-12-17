/** Error codes and English messages: integrations. Gathered into ERR in ../app-error.ts. */
export const INTEGRATIONS_ERRORS = {
  // ── application-settings ────────────────────────────────────────
  APP_SETTINGS_SMTP_HOST_FROM_REQUIRED: 'SMTP host and from are required',
  APP_SETTINGS_SMTP_VERIFY_FAILED: 'Unable to verify SMTP connection',
  APP_SETTINGS_TELEGRAM_TOKEN_REQUIRED: 'Telegram botToken is required',
  APP_SETTINGS_TELEGRAM_TOKEN_INVALID: 'Telegram bot token is invalid',
  APP_SETTINGS_TELEGRAM_UNREACHABLE: 'Unable to connect to Telegram',
  APP_SETTINGS_WORKSPACE_REQUIRED: 'Workspace is required',
  APP_SETTINGS_PUBLIC_URL_INVALID: 'publicUrl must be a valid URL',
  APP_SETTINGS_FIELD_REQUIRED: '{{field}} is required',
  // ── backups ─────────────────────────────────────────────────────
  BACKUP_LOCAL_REFERENCE_INVALID: 'Invalid local backup reference',
  BACKUP_FILE_NOT_FOUND: 'Backup file was not found',
  BACKUP_LOCAL_ROOT_NOT_CONFIGURED: 'BACKUP_LOCAL_ROOT is not configured',
  BACKUP_LOCAL_DESTINATION_INVALID: 'Invalid local backup destination',
  BACKUP_NEXTCLOUD_NOT_CONNECTED: 'Nextcloud WebDAV is not connected',
  BACKUP_NEXTCLOUD_URL_NOT_CONFIGURED: 'Nextcloud WebDAV URL is not configured',
  BACKUP_NEXTCLOUD_DESTINATION_INVALID: 'Invalid Nextcloud backup destination',
  BACKUP_IMPORT_PREVIEW_EXPIRED:
    'Import preview has expired. Preview this backup again before restoring.',
  BACKUP_NO_WORKSPACE_DATA: 'Backup does not contain workspace data',
  BACKUP_UNKNOWN_COLLECTION: 'Backup contains unsupported collection: {{table}}',
  BACKUP_FILE_REQUIRED: 'Backup file is required',
  BACKUP_PASSWORD_REQUIRED: 'A backup password is required for the first configuration',
  BACKUP_NOT_CONFIGURED: 'Backup is not configured',
  BACKUP_RUN_NOT_FOUND: 'Backup run was not found',
  BACKUP_CONFIG_NOT_FOUND: 'Backup configuration was not found',
  BACKUP_OWNER_ONLY: 'Only the workspace owner can manage backups',
  BACKUP_DESTINATION_UNSUPPORTED: 'Unsupported backup destination',
  BACKUP_TIME_INVALID: 'Daily backup time must be HH:mm',
  BACKUP_TIME_ZONE_INVALID: 'Invalid backup time zone',
  BACKUP_RETENTION_INVALID: 'Retention count must be at least one',
  BACKUP_DESTINATION_PATH_INVALID: 'Invalid backup destination path',
  BACKUP_ARCHIVE_PASSWORD_REQUIRED: 'Backup password is required',
  BACKUP_ARCHIVE_PASSWORD_INVALID: 'Backup password is invalid',
  BACKUP_ARCHIVE_CORRUPTED: 'Backup is corrupted',
  BACKUP_ARCHIVE_TOO_LARGE: 'Backup is too large',
  // ── bank-sync ───────────────────────────────────────────────────
  BANK_SYNC_ACCOUNT_UNKNOWN: 'Account {{id}} is not in this connection',
  BANK_SYNC_WALLET_NOT_IN_WORKSPACE: 'Wallet does not belong to this workspace',
  BANK_SYNC_CONNECTION_NOT_FOUND: 'Bank-sync connection not found',
  BANK_SYNC_CONNECTION_DISCONNECTED: 'This connection is disconnected',
  BANK_SYNC_NO_CREDENTIALS: 'This connection has no credentials',
  BANK_SYNC_PROVIDER_UNKNOWN: 'Unknown bank-sync provider "{{provider}}"',
  BANK_SYNC_PROVIDER_NOT_TOKEN: '{{provider}} is authorized in the browser, not with a token',
  BANK_SYNC_PROVIDER_NOT_REDIRECT:
    '{{provider}} is connected with a setup token, not in the browser',
  BANK_SYNC_LINK_STATE_MISMATCH: 'This authorization was not started here, or has expired',
  BANK_SYNC_ACCOUNT_FEEDS_OTHER_WALLET: 'That provider account already feeds another wallet',
  BANK_SYNC_WALLET_HAS_FEED:
    'That wallet already has a bank feed: switch it instead of adding a second one',
  BANK_SYNC_NEEDS_REAUTH: 'The provider no longer accepts this connection: link it again',
  BANK_SYNC_UNAVAILABLE: 'The provider asked to try again later; the connection itself is fine',
  BANK_SYNC_TOO_SOON:
    'This connection is being pulled now or was pulled moments ago: try again in {{seconds}} s',
  BANK_SYNC_SIMPLEFIN_TOKEN_REJECTED:
    'SimpleFIN did not accept the setup token: it may have been used already (a token works once)',
  BANK_SYNC_SIMPLEFIN_CLAIM_FAILED: 'SimpleFIN claim failed with HTTP {{status}}',
  BANK_SYNC_SIMPLEFIN_ERRORS: 'SimpleFIN: {{errors}}',
  BANK_SYNC_SETUP_TOKEN_EMPTY: 'Setup token is empty',
  BANK_SYNC_SETUP_TOKEN_INVALID: 'Setup token is not a SimpleFIN token',
  BANK_SYNC_SIMPLEFIN_CLAIM_URL_INSECURE: 'SimpleFIN claim URL must use https',
  BANK_SYNC_SIMPLEFIN_ACCESS_URL_INVALID: 'SimpleFIN returned an access URL that is not a URL',
  BANK_SYNC_SIMPLEFIN_ACCESS_URL_INSECURE: 'SimpleFIN access URL must be https with credentials',
  BANK_SYNC_SIMPLEFIN_HTTP_ERROR: 'SimpleFIN answered HTTP {{status}}',
  BANK_SYNC_SIMPLEFIN_TIMEOUT: 'SimpleFIN did not answer in time',
  BANK_SYNC_SIMPLEFIN_UNREADABLE: 'SimpleFIN sent an unreadable answer',
  BANK_SYNC_SIMPLEFIN_UNREACHABLE: 'SimpleFIN could not be reached',
  BANK_SYNC_ENABLEBANKING_CREDENTIALS_MISSING:
    'Enable Banking needs the application id and the private key of its registered certificate',
  BANK_SYNC_ENABLEBANKING_KEY_INVALID: 'That private key is not a usable RSA key',
  BANK_SYNC_ENABLEBANKING_NO_AUTH_URL: 'Enable Banking did not return an authorization URL',
  BANK_SYNC_ENABLEBANKING_NO_SESSION: 'Enable Banking did not return a session',
  BANK_SYNC_ENABLEBANKING_HTTP_ERROR: 'Enable Banking answered HTTP {{status}}',
  BANK_SYNC_ENABLEBANKING_TIMEOUT: 'Enable Banking did not answer in time',
  BANK_SYNC_ENABLEBANKING_UNREADABLE: 'Enable Banking sent an unreadable answer',
  BANK_SYNC_ENABLEBANKING_UNREACHABLE: 'Enable Banking could not be reached',
  // ── item-images ─────────────────────────────────────────────────
  ITEM_IMAGE_NOT_FOUND: 'No picture for this item',
  ITEM_IMAGES_UNAVAILABLE: 'Picture search is unavailable right now',
  // ── maps ────────────────────────────────────────────────────────
  MAPS_TILE_UNKNOWN: 'Unknown map style or tile',
  MAPS_TILES_UNAVAILABLE: 'Map tiles are unavailable',
  // ── mcp ─────────────────────────────────────────────────────────
  MCP_CREDENTIALS_REQUIRED:
    'The MCP endpoint takes an API key in the X-Api-Key header or an OAuth access token',
  MCP_ACCESS_TOKEN_INVALID: 'The access token is invalid, expired or revoked',
  MCP_OAUTH_REQUEST_INVALID:
    'This connection request is not valid: the app is unknown or its return address does not match',
  MCP_OAUTH_SCOPES_INVALID: 'Choose at least one permission your role in this workspace allows',
  MCP_OAUTH_GRANT_NOT_FOUND: 'Connected app not found',
  MCP_OAUTH_UNAVAILABLE: 'Connecting apps needs APP_URL or FRONTEND_URL set on the server',
  MCP_RECEIPT_NOT_FOUND: 'Receipt not found',
  MCP_CONFIRM_TOKEN_INVALID:
    'This confirmToken is not valid for this workspace and API key. Call {{tool}} again without confirmToken for a new preview',
  MCP_CONFIRM_TOKEN_EXPIRED:
    'This confirmToken has expired: it lasts 10 minutes. Call {{tool}} again without confirmToken for a new preview',
  MCP_CONFIRM_TOKEN_MISMATCH:
    'This confirmToken was issued for another tool or other arguments. Repeat the previewed {{tool}} call with exactly the same arguments, or call it without confirmToken for a new preview',
  MCP_CONFIRM_TOKEN_USED:
    'This confirmToken has been used already. Call {{tool}} again without confirmToken for a new preview',
  MCP_CONFIRM_ROWS_CHANGED:
    'The rows {{tool}} would change are no longer the ones the preview showed. Call it again without confirmToken and check the new preview',
  // ── observability ───────────────────────────────────────────────
  OBSERVABILITY_METRICS_TOKEN_REQUIRED: 'Metrics token is required',
  OBSERVABILITY_METRICS_TOKEN_INVALID: 'Invalid metrics token',
  // ── open-protocol-integrations ──────────────────────────────────
  OPEN_PROTOCOL_S3_NOT_CONFIGURED: 'S3-compatible storage is not configured',
  OPEN_PROTOCOL_WEBDAV_NOT_CONFIGURED: 'WebDAV storage is not configured',
  OPEN_PROTOCOL_IMAP_NOT_CONFIGURED: 'IMAP inbox is not configured',
  OPEN_PROTOCOL_S3_FIELDS_REQUIRED: 'S3 endpoint and bucket are required',
  OPEN_PROTOCOL_WEBDAV_URL_REQUIRED: 'WebDAV URL is required',
  OPEN_PROTOCOL_IMAP_FIELDS_REQUIRED: 'IMAP host, user, and password are required',
  OPEN_PROTOCOL_S3_CONNECT_FAILED: 'Failed to connect S3-compatible storage: {{reason}}',
  OPEN_PROTOCOL_WEBDAV_CONNECT_FAILED: 'Failed to connect WebDAV storage: {{reason}}',
  OPEN_PROTOCOL_IMAP_CONNECT_FAILED: 'Failed to connect IMAP inbox: {{reason}}',
  // ── push ────────────────────────────────────────────────────────
  PUSH_NOT_CONFIGURED: 'Web push is not configured on this server',
  PUSH_ENDPOINT_INSECURE: 'Push endpoint must be an https URL',
  PUSH_ENDPOINT_TAKEN: 'This push endpoint belongs to another account',
  // ── reports ─────────────────────────────────────────────────────
  REPORT_RECIPIENT_REQUIRED: 'At least one recipient is required',
  REPORT_TEMPLATE_UNKNOWN: 'Unknown template: {{id}}',
  REPORT_TEMPLATE_FORMATS: '{{template}} supports only {{formats}}',
  REPORT_BALANCE_SHEET_ON_SCREEN: 'Balance Sheet has its own on-screen view',
  REPORT_PDF_MONTH_LIMIT:
    'Categories by Month fits {{limit}} months on a PDF page; choose Excel or CSV for a longer period',
  REPORT_MONTH_LIMIT: 'Categories by Month covers at most {{limit}} months',
  REPORT_FILE_NOT_FOUND: 'Report file not found',
  // ── subscriptions ───────────────────────────────────────────────
  SUBSCRIPTION_BUDGET_NOT_FOUND: 'Budget not found',
  SUBSCRIPTION_NOT_FOUND: 'Subscription not found',
  SUBSCRIPTION_OWNER_NOT_MEMBER: 'Subscription owner must be a workspace member',
  SUBSCRIPTION_SINKING_FUND_CADENCE:
    'Only quarterly, half-yearly and annual subscriptions need a sinking fund',
  SUBSCRIPTION_GOALS_UNAVAILABLE: 'Goals are not available',
  SUBSCRIPTION_CHARGE_DATE_REQUIRED: 'chargeDate is required without a transactionId',
  SUBSCRIPTION_PAYMENT_NOT_FOUND: 'Subscription payment not found',
  SUBSCRIPTION_TRANSACTION_NOT_FOUND: 'Transaction not found',
  SUBSCRIPTION_TRANSACTION_ALREADY_PAYMENT: 'This transaction is already a subscription payment',
  SUBSCRIPTION_MERGE_SOURCE_NOT_DETECTED: 'Only a detected subscription can be merged',
  SUBSCRIPTION_MERGE_TARGET_INVALID: 'Merge with another subscription that is not cancelled',
  // ── telegram ────────────────────────────────────────────────────
  TELEGRAM_WEBHOOK_AUTH_INVALID: 'Invalid Telegram webhook authentication',
  TELEGRAM_BOT_NOT_CONFIGURED: 'Telegram bot is not configured',
  TELEGRAM_BOT_USERNAME_MISSING: 'Telegram did not return the bot username',
  TELEGRAM_CHAT_NOT_OWN: 'chatId must be your connected Telegram chat',
  TELEGRAM_CHAT_NOT_CONNECTED:
    'Telegram chat is not connected. Provide chatId or connect Telegram first.',
  TELEGRAM_BOT_NOT_CONFIGURED_ON_SERVER: 'Telegram bot is not configured on the server',
  TELEGRAM_REPORT_TYPE_UNSUPPORTED: 'Unsupported report type for Telegram',
  TELEGRAM_TOKEN_REJECTED: '{{reason}}',
  TELEGRAM_API_ERROR: 'Telegram API error: {{reason}}',
  TELEGRAM_FILE_DOWNLOAD_FAILED: 'Failed to download the file from Telegram',
  // ── calendar feed ───────────────────────────────────────────────
  CALENDAR_FEED_NOT_FOUND: 'Calendar feed not found',
  CALENDAR_FEED_CHANGED: 'The calendar link was just changed elsewhere. Reload the page.',
  // ── vendor-icons ────────────────────────────────────────────────
  VENDOR_ICON_DOMAIN_INVALID: 'Not a vendor domain',
  VENDOR_ICON_NOT_FOUND: 'No icon for this vendor',
  VENDOR_ICONS_UNAVAILABLE: 'Vendor icons are unavailable',
  // ── webhooks ────────────────────────────────────────────────────
  WEBHOOK_TOKEN_MISSING: 'Missing webhook token',
  WEBHOOK_TOKEN_INVALID: 'Invalid or inactive webhook token',
  WEBHOOK_DELIVERY_NOT_FOUND: 'Delivery not found',
  WEBHOOK_ENDPOINT_NOT_FOUND: 'Webhook endpoint not found',
  WEBHOOK_SUBSCRIPTION_NOT_FOUND: 'Webhook subscription not found',
  WEBHOOK_FILE_TOO_LARGE: 'File exceeds maximum allowed size of 50MB',
  WEBHOOK_FILE_MISSING: 'No file provided',
} as const;
