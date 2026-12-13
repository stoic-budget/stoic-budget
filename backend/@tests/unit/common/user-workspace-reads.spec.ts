import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * `user.workspaceId` is the workspace a user registered with (users.workspace_id).
 * Switching workspace never changes it, so scoping a request by it shows one
 * workspace's data in every other one. The workspace of a request is
 * `@WorkspaceId()`, set by WorkspaceContextGuard from X-Workspace-Id.
 *
 * The files below read it on purpose: they create or repair that registration
 * workspace, or fall back to it where no request exists.
 */
const ALLOWED = new Set([
  // Registration, the dev admin bootstrap and the login response.
  'modules/auth/auth.service.ts',
  'modules/auth/auth-user-payload.ts',
  // GET /auth/me reports the registration workspace, as the login response does.
  'modules/auth/current-user.view.ts',
  // ensureUserWorkspace and clearing it when the member is removed.
  'modules/workspaces/workspaces.service.ts',
  // Creates the workspace of an account made by single sign-on when its first
  // sign-in failed before the workspace was made.
  'modules/auth/oidc/oidc-accounts.service.ts',
  // Onboarding edits the registration workspace.
  'modules/users/users.service.ts',
  // Settings read by mail and scheduled reports, which have no request.
  'modules/application-settings/application-settings.service.ts',
  // Chats connected before telegram_workspace_id was recorded.
  'modules/telegram/telegram.service.ts',
  'modules/telegram/telegram-connection.util.ts',
  'common/utils/seed-demo.util.ts',
  // Account security events (password, 2FA, email, data export, opening or
  // closing sign-up, single sign-on or MCP app registration) belong to the user
  // rather than a workspace; the audit log files them under the home one.
  'modules/auth/oidc/oidc-audit.ts',
  'modules/auth/oidc/oidc-settings.service.ts',
  'modules/auth/password-reset.service.ts',
  'modules/auth/two-factor.service.ts',
  // Adding, removing or a cloned-looking passkey.
  'modules/auth/passkeys/passkey-helpers.ts',
  'modules/auth/registration-settings.service.ts',
  'modules/mcp-oauth/mcp-oauth-clients.service.ts',
  'modules/users/services/account-data.service.ts',
  'modules/users/services/email-change.service.ts',
  'modules/users/password-changed.ts',
]);

const SRC = path.join(process.cwd(), 'src');
const READ = /\buser\??\.workspaceId\b/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === 'migrations' ? [] : sourceFiles(full);
    }
    return entry.name.endsWith('.ts') ? [full] : [];
  });
}

describe('user.workspaceId reads', () => {
  it('stay in the files that manage the registration workspace', () => {
    const offenders = sourceFiles(SRC)
      .map(file => path.relative(SRC, file).split(path.sep).join('/'))
      .filter(file => !ALLOWED.has(file))
      .flatMap(file =>
        readFileSync(path.join(SRC, file), 'utf8')
          .split('\n')
          .map((line, index) => ({ file, line: index + 1, text: line.trim() }))
          .filter(({ text }) => READ.test(text)),
      );

    expect(offenders).toEqual([]);
  });
});
