/** Error codes and English messages: accounts. Gathered into ERR in ../app-error.ts. */
export const ACCOUNTS_ERRORS = {
  // ── auth ────────────────────────────────────────────────────────────────
  AUTH_CSRF_TOKEN_INVALID: 'Invalid CSRF token',
  AUTH_API_KEY_INVALID: 'Invalid or revoked API key',
  AUTH_API_KEY_WRONG_WORKSPACE: 'API key is not valid for the requested workspace',
  AUTH_API_KEY_ROUTE_FORBIDDEN: 'This route does not accept scoped API keys',
  AUTH_NOT_AUTHENTICATED: 'User not authenticated',
  AUTH_USER_INACTIVE: 'User is inactive',
  AUTH_ACCOUNT_INACTIVE: 'User account is inactive',
  AUTH_USER_NOT_FOUND_OR_INACTIVE: 'User not found or inactive',
  AUTH_EMAIL_TAKEN: 'User with this email already exists',
  AUTH_REGISTRATION_CLOSED:
    'Registration on this server is closed. Ask its administrator for an invitation',
  AUTH_INVALID_CREDENTIALS: 'Invalid credentials',
  AUTH_INVITATION_NOT_PENDING: 'Invitation is not pending',
  AUTH_INVITATION_EMAIL_MISMATCH: 'Email does not match invitation',
  AUTH_TOKEN_TYPE_INVALID: 'Invalid token type',
  AUTH_TOKEN_PAYLOAD_INVALID: 'Invalid token payload',
  AUTH_TOKEN_REVOKED: 'Token has been revoked',
  AUTH_SESSION_MISSING: 'Session is missing',
  AUTH_SESSION_NOT_ACTIVE: 'Session is not active',
  AUTH_SESSION_NOT_FOUND: 'Session not found',
  AUTH_REFRESH_TOKEN_MISMATCH: 'Refresh token does not match session',
  AUTH_REFRESH_TOKEN_INVALID: 'Invalid refresh token',
  AUTH_REFRESH_TOKEN_VERSION_MISSING: 'Refresh token version missing',
  AUTH_RESET_LINK_INVALID: 'Reset link is invalid or has expired',
  AUTH_CURRENT_PASSWORD_INCORRECT: 'Current password is incorrect',
  AUTH_2FA_ALREADY_ENABLED: 'Two-factor authentication is already enabled',
  AUTH_2FA_NOT_ENABLED: 'Two-factor authentication is not enabled',
  AUTH_2FA_SETUP_NOT_STARTED: 'Start the setup before confirming a code',
  AUTH_2FA_VERIFICATION_CODE_INVALID: 'Invalid verification code',
  AUTH_2FA_CODE_INVALID: 'Invalid two-factor code',
  // ── single sign-on (OpenID Connect) ─────────────────────────────────────
  OIDC_DISABLED: 'Single sign-on is not set up on this server',
  OIDC_ISSUER_INSECURE: 'The provider address must use https',
  OIDC_PROVIDER_UNAVAILABLE: 'The sign-in provider did not answer. Try again later',
  OIDC_ISSUER_MISMATCH: 'The provider answered for a different issuer than the one configured',
  OIDC_STATE_INVALID: 'This sign-in has expired or was already used. Start again',
  OIDC_PROVIDER_DENIED: 'The sign-in provider did not sign you in',
  OIDC_TOKEN_INVALID: 'The answer from the sign-in provider could not be verified',
  OIDC_EMAIL_NOT_VERIFIED:
    'The sign-in provider has not verified the e-mail address of this account',
  OIDC_ACCOUNT_EXISTS:
    'An account with this e-mail already exists. Sign in with your password, then link single sign-on in your security settings',
  OIDC_SIGNUP_NOT_ALLOWED:
    'No account is linked to this sign-in, and new accounts cannot be made with it',
  OIDC_DOMAIN_NOT_ALLOWED: 'Accounts with this e-mail domain cannot be made here',
  OIDC_IDENTITY_LINKED_ELSEWHERE: 'This provider account is already linked to another user',
  OIDC_IDENTITY_NOT_FOUND: 'Linked account not found',
  OIDC_LAST_SIGN_IN_METHOD:
    'This is your only way to sign in. Set a password first in the Password section of your security settings',
  OIDC_SIGN_IN_EXPIRED: 'The sign-in took too long. Start again',
  OIDC_REAUTH_NOT_FRESH: 'The sign-in provider did not confirm a fresh sign-in. Start again',
  OIDC_REAUTH_WRONG_ACCOUNT: 'Sign in with the provider account that is linked to you',
  AUTH_STEP_UP_REQUIRED: 'Sign in with your provider again before setting a password',
  AUTH_PASSWORD_ALREADY_SET:
    'This account already has a password. Change it with your current password',
  AUTH_PASSKEYS_UNAVAILABLE: 'Passkeys need APP_URL to be set on this server',
  AUTH_PASSKEY_INVALID: 'The passkey could not be verified',
  AUTH_PASSKEY_COUNTER_REGRESSION:
    'This passkey reported an older use count than before and was refused',
  AUTH_PASSKEY_REGISTRATION_INVALID: 'The new passkey could not be verified. Try again',
  AUTH_PASSKEY_ALREADY_REGISTERED: 'This passkey is already registered',
  AUTH_PASSKEY_NOT_FOUND: 'Passkey not found',
  AUTH_PASSKEY_NAME_REQUIRED: 'Give the passkey a name',
  AUTHZ_PERMISSIONS_REQUIRED: 'Insufficient permissions. Required: {{permissions}}',
  AUTHZ_API_KEY_SCOPE_MISSING: 'API key scope missing: {{scopes}}',
  // ── api keys ────────────────────────────────────────────────────────────
  API_KEY_EXPIRES_AT_INVALID: 'expiresAt is not a date',
  API_KEY_NOT_FOUND: 'API key not found',
  // ── users ───────────────────────────────────────────────────────────────
  USER_ACCOUNT_NOT_FOUND: 'Account not found',
  USER_EMAIL_UNCHANGED: 'That is already your email address',
  USER_EMAIL_IN_USE: 'Email already in use',
  USER_EMAIL_CONFIRM_LINK_INVALID: 'Confirmation link is invalid or has expired',
  USER_PROFILE_UPDATE_OWN_ONLY: 'You can only update your own profile',
  USER_PERMISSIONS_INVALID: 'Invalid permissions: {{permissions}}',
  USER_PERMISSIONS_NOT_HELD: 'Cannot grant permissions you do not hold: {{permissions}}',
  USER_DELETE_ADMIN_ONLY: 'Only admins can delete users',
  USER_DELETE_SELF_FORBIDDEN: 'You cannot delete your own account',
  USER_DELETE_ONLY_OWNER:
    'You are the only owner of workspace "{{workspace}}". Transfer ownership or delete the workspace before deleting your account.',
  USER_DELETE_ONLY_MEMBER:
    'You are the only member of workspace "{{workspace}}", so there is nobody to hand it to. Delete the workspace first, then your account.',
  // ── workspaces (context, refs, backgrounds) ─────────────────────────────
  WORKSPACE_CONTEXT_REQUIRED: 'Workspace context is required',
  WORKSPACE_REF_NOT_FOUND: 'Referenced record not found in this workspace',
  WORKSPACE_BACKGROUND_UNAVAILABLE: 'That picture is no longer available',
  // ── audit ───────────────────────────────────────────────────────────────
  AUDIT_ROLLBACK_OWNER_OR_ADMIN_ONLY: 'Only the workspace owner or an admin can roll back changes',
  AUDIT_ROLLBACK_WORKSPACE_OWNER_ONLY:
    "Only the workspace owner can roll back a change to the workspace's own settings",
  AUDIT_ROLLBACK_VAT_STATUS: "Change the VAT status in Tax settings; it can't be rolled back here",
  AUDIT_ROLLBACK_NOT_HERE: "This change can't be rolled back from the activity log",
  TRANSACTION_ALREADY_BACK: 'This transaction is already back',
  AUDIT_ROLLBACK_PERIOD_FILED:
    "This transaction is dated in a period whose tax return is filed, so it can't come back. Reopen the return first.",
  AUDIT_ROLLBACK_CATEGORY_GONE: "Its category was deleted, so it can't come back",
  AUDIT_ROLLBACK_ACCOUNT_GONE: "Its account was deleted, so it can't come back",
  AUDIT_ROLLBACK_BRANCH_GONE: "Its branch was deleted, so it can't come back",
  AUDIT_ROLLBACK_FAILED: "Couldn't roll back this change",
  AUDIT_ROLLBACK_CHANGED_SINCE: 'Changed again since; roll back the later change first',
  AUDIT_ROLLBACK_OWNER_LEFT:
    "The person this row belonged to has left the workspace, so it can't come back",
  AUDIT_ROLLBACK_STATEMENT_GONE: "Its statement was deleted for good, so it can't come back",
  AUDIT_ROLLBACK_STATEMENT_IN_TRASH: 'Its statement is in the trash; restore the statement first',
  AUDIT_ROLLBACK_PARENT_GONE:
    "The transaction this fee or interest belonged to is gone, so it can't come back",
  AUDIT_ROLLBACK_EARLIER_OWNER_LEFT:
    "The person it belonged to before has left the workspace, so this change can't be rolled back",
  AUDIT_ROLLBACK_PRIVATE_NOT_YOURS:
    'Rolling this back would make the transaction private again, and only the person it belongs to can do that',
  AUDIT_ENTITY_ID_REQUIRED: 'Audit event requires entityId',
  AUDIT_WORKSPACE_NOT_FOUND: 'Workspace not found for audit event',
  AUDIT_EVENT_NOT_FOUND: 'Audit event not found',
  AUDIT_EVENT_OUT_OF_SCOPE: 'Audit event is outside workspace scope',
  AUDIT_EVENT_NOT_UNDOABLE: 'Audit event is not undoable',
  // ── common: files, egress, health ───────────────────────────────────────
  ENTITY_NOT_FOUND: '{{entity}} not found',
  FILE_NOT_PROVIDED: 'No file provided',
  FILE_EMPTY: 'The file is empty',
  FILE_BASE64_INVALID: 'The file content is not valid base64',
  FILE_TOO_LARGE_MB: 'The file exceeds {{limit}} MB',
  FILE_SIZE_EXCEEDED: 'File size exceeds maximum allowed size of {{limit}}MB',
  FILE_TYPE_NOT_ALLOWED: 'File type {{mimetype}} is not allowed',
  FILE_TYPE_NOT_ALLOWED_LIST:
    'File type {{mimetype}} is not allowed. Allowed types: PDF, XLSX, XLS, CSV, DOCX, OFX, QIF, camt.053, MT940, JPG, PNG, TIFF, BMP, WEBP',
  FILE_STATEMENT_FORMAT_UNRECOGNISED:
    'File content is not a recognised statement format (OFX/QFX, QIF, camt.053 or MT940)',
  FILE_SIGNATURE_MISMATCH: 'File content does not match its declared type ({{mimetype}})',
  FILE_RECEIPT_TYPE_UNSUPPORTED: 'Only image, PDF and e-invoice XML receipt files are supported',
  FILE_HEIC_UNSUPPORTED:
    "This HEIC photo couldn't be read. Save it as JPEG or PNG and upload it again",
  FILE_HEIC_TOO_LARGE:
    'This photo is {{megapixels}} megapixels; HEIC photos up to {{limit}} megapixels can be read. Take it at a lower resolution or save it as JPEG, then upload it again',
  FILE_HEIC_BUSY: 'The server is busy turning photos into JPEG. Try again in a minute',
  FILE_HEIC_CONVERT_FAILED:
    "The server couldn't turn this photo into JPEG right now. Try again in a minute, or upload it as JPEG",
  FILE_HEIC_OVER_MEMORY:
    'This photo is too large for the server to turn into JPEG. Save it as JPEG and upload it again',
  FILE_CONTENT_UNAVAILABLE: 'File content is unavailable',
  FILE_PUBLIC_UPLOAD_TYPE_UNSUPPORTED: 'Unsupported public upload type',
  FILE_AVATAR_TYPE_UNSUPPORTED: 'Unsupported avatar type: {{mimetype}}',
  // ── ZIP containers (XLSX, DOCX): zip-bomb guard ─────────────────────────
  ZIP_ENTRY_ZIP64_SIZE_UNSUPPORTED: 'Unsupported ZIP entry: ZIP64 size format ({{context}})',
  ZIP_ENTRY_RATIO_EXCEEDED: 'ZIP entry compression ratio exceeds {{maxRatio}}:1 ({{context}})',
  ZIP_ENTRY_ZIP64_EXTRA_UNSUPPORTED: 'Unsupported ZIP entry: ZIP64 extra field ({{context}})',
  ZIP_ENTRY_STREAMING_UNSUPPORTED:
    'Unsupported ZIP entry: streaming (data-descriptor) entries are not supported',
  ZIP_EXTRA_FIELD_MALFORMED: 'Malformed ZIP extra field',
  ZIP_CENTRAL_DIRECTORY_MALFORMED: 'Malformed ZIP central directory',
  ZIP_LOCAL_HEADER_MALFORMED: 'Malformed ZIP local file header',
  ZIP_ZIP64_DIRECTORY_UNSUPPORTED: 'Unsupported ZIP: ZIP64 central directory',
  ZIP_MULTI_DISK_UNSUPPORTED: 'Unsupported ZIP: multi-disk archive (entry count fields disagree)',
  ZIP_UNCOMPRESSED_TOO_LARGE: 'ZIP contents would decompress to more than {{limit}} bytes',
  EGRESS_HOST_NOT_ALLOWED: 'Destination host is not allowed',
  EGRESS_ADDRESS_NOT_ALLOWED: 'Destination address is not allowed',
  EGRESS_HOST_UNRESOLVED: 'Destination host cannot be resolved',
  EGRESS_ADDRESS_BLOCKED: 'Destination resolves to a blocked address',
  EGRESS_URL_INVALID: 'Destination URL is invalid',
  EGRESS_PROTOCOL_NOT_ALLOWED: 'Destination URL protocol is not allowed',
  EGRESS_TOO_MANY_REDIRECTS: 'Destination redirected too many times',
  APP_NOT_READY: 'Service is not ready',
  CONTRACT_RESPONSE_DRIFT: '{{handler}} answered outside its contract',
} as const;
