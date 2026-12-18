import type { Request } from 'express';
import type { Workspace } from '../../entities/workspace.entity';
import type {
  WorkspaceMemberPermissions,
  WorkspaceRole,
} from '../../entities/workspace-member.entity';
import type { AuthenticatedUser } from '../../modules/auth/strategies/jwt.strategy';

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
  workspace?: Workspace;
  workspaceRole?: WorkspaceRole;
  /** The caller's membership row in `workspace`, so `owner=me` needs no extra query. */
  workspaceMemberId?: string;
  workspaceMemberPermissions?: WorkspaceMemberPermissions | null;
  apiKeyWorkspaceId?: string;
  /** Set when the request authenticated with an API key; `scopes` null = unrestricted (legacy key). */
  apiKey?: { id: string; name: string; prefix: string; scopes: string[] | null };
  /** Set when the request came to the MCP endpoint with an OAuth access token. */
  mcpGrant?: {
    id: string;
    clientId: string;
    clientName: string;
    workspaceId: string;
    scopes: string[];
  };
  /** What a handler read before it changed or deleted a record: the audit trail's "before". */
  auditBefore?: Record<string, unknown>;
  requestId?: string;
  traceId?: string;
}
