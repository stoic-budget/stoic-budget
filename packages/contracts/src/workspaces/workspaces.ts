import * as Schema from 'effect/Schema';
import { Timestamp, type Wire } from '../common/wire';

export const WorkspaceRole = Schema.Literals(['owner', 'admin', 'member', 'viewer', 'accountant']);
export type WorkspaceRole = Wire<typeof WorkspaceRole>;

export const WorkspaceMemberPermissions = Schema.Struct({
  canEditStatements: Schema.optional(Schema.Boolean),
  canEditCustomTables: Schema.optional(Schema.Boolean),
  canEditCategories: Schema.optional(Schema.Boolean),
  canEditDataEntry: Schema.optional(Schema.Boolean),
  canShareFiles: Schema.optional(Schema.Boolean),
});
export type WorkspaceMemberPermissions = Wire<typeof WorkspaceMemberPermissions>;

/** One entry of `GET /workspaces`: a workspace as the caller is a member of it. */
export const WorkspaceSummary = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  description: Schema.NullOr(Schema.String),
  icon: Schema.NullOr(Schema.String),
  color: Schema.NullOr(Schema.String),
  backgroundImage: Schema.NullOr(Schema.String),
  currency: Schema.String,
  isFavorite: Schema.Boolean,
  /** `version`: a past version of a workspace opened to look at, read only. */
  kind: Schema.optional(Schema.Literals(['standard', 'version'])),
  /** For an opened version: which version, of which workspace, taken when. */
  version: Schema.optional(
    Schema.NullOr(
      Schema.Struct({ id: Schema.String, takenAt: Timestamp, sourceWorkspaceId: Schema.String }),
    ),
  ),
  settings: Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown)),
  ownerId: Schema.NullOr(Schema.String),
  createdAt: Timestamp,
  updatedAt: Timestamp,
  memberRole: Schema.optional(WorkspaceRole),
  memberPermissions: Schema.optional(Schema.NullOr(WorkspaceMemberPermissions)),
  /** The caller's interface language here; null until one is chosen or adopted. */
  memberLocale: Schema.optional(Schema.NullOr(Schema.String)),
  stats: Schema.optional(
    Schema.Struct({
      integrationCount: Schema.Number,
      recentActivity: Schema.Boolean,
      memberCount: Schema.Number,
      lastAccessedAt: Schema.NullOr(Timestamp),
    }),
  ),
});
export type WorkspaceSummary = Wire<typeof WorkspaceSummary>;

export const WorkspaceList = Schema.Array(WorkspaceSummary);
export type WorkspaceList = Wire<typeof WorkspaceList>;

/** A member as `GET /workspaces/me` lists them. User fields are absent when the user row is gone. */
export const WorkspaceMember = Schema.Struct({
  /** The user's id. */
  id: Schema.String,
  /** The membership row, which is what owns transactions and wallets. */
  memberId: Schema.String,
  email: Schema.optional(Schema.String),
  name: Schema.optional(Schema.String),
  avatarUrl: Schema.optional(Schema.NullOr(Schema.String)),
  timeZone: Schema.optional(Schema.NullOr(Schema.String)),
  role: WorkspaceRole,
  permissions: Schema.NullOr(WorkspaceMemberPermissions),
  joinedAt: Timestamp,
});
export type WorkspaceMember = Wire<typeof WorkspaceMember>;

export const WorkspaceInvitation = Schema.Struct({
  id: Schema.String,
  email: Schema.String,
  role: WorkspaceRole,
  permissions: Schema.NullOr(WorkspaceMemberPermissions),
  status: Schema.String,
  token: Schema.String,
  expiresAt: Schema.NullOr(Timestamp),
  createdAt: Timestamp,
  link: Schema.String,
});
export type WorkspaceInvitation = Wire<typeof WorkspaceInvitation>;

/** `GET /workspaces/me`: the open workspace (`X-Workspace-Id`, else the home one), its members and open invitations. */
export const WorkspaceOverview = Schema.Struct({
  workspace: Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    ownerId: Schema.NullOr(Schema.String),
    createdAt: Timestamp,
  }),
  members: Schema.Array(WorkspaceMember),
  invitations: Schema.Array(WorkspaceInvitation),
});
export type WorkspaceOverview = Wire<typeof WorkspaceOverview>;

/** `GET /workspaces/:id`: the workspace with its members. */
export const WorkspaceDetail = Schema.Struct({
  ...WorkspaceSummary.fields,
  members: Schema.Array(WorkspaceMember),
});
export type WorkspaceDetail = Wire<typeof WorkspaceDetail>;

/** `GET /workspaces/invitations/:token`: public, so only what the invite page shows. */
export const InvitationPreview = Schema.Struct({
  status: Schema.Literals(['pending', 'accepted', 'cancelled', 'expired']),
  email: Schema.String,
  workspace: Schema.Struct({ id: Schema.String, name: Schema.String }),
  role: WorkspaceRole,
  expiresAt: Schema.NullOr(Timestamp),
});
export type InvitationPreview = Wire<typeof InvitationPreview>;

/** `POST /workspaces/invitations/:token/accept`. */
export const InvitationAccepted = Schema.Struct({
  message: Schema.String,
  workspaceId: Schema.String,
});
export type InvitationAccepted = Wire<typeof InvitationAccepted>;

/** `GET /workspaces/backgrounds/search`: one page of Openverse photos for a background. */
export const BackgroundSearchPage = Schema.Struct({
  results: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      title: Schema.String,
      creator: Schema.NullOr(Schema.String),
      license: Schema.String,
      /** The credit line Openverse composes; shown verbatim. */
      attribution: Schema.String,
      sourceUrl: Schema.NullOr(Schema.String),
    }),
  ),
  page: Schema.Number,
  hasMore: Schema.Boolean,
});
export type BackgroundSearchPage = Wire<typeof BackgroundSearchPage>;

/** `PATCH /workspaces/:id/favorite`. */
export const WorkspaceFavorite = Schema.Struct({ isFavorite: Schema.Boolean });
export type WorkspaceFavorite = Wire<typeof WorkspaceFavorite>;

/** `PUT /workspaces/:id/locale`: the caller's language as stored for this workspace. */
export const WorkspaceMemberLocale = Schema.Struct({ locale: Schema.String });
export type WorkspaceMemberLocale = Wire<typeof WorkspaceMemberLocale>;

/** `PUT /workspaces/:id/background`: the stored picture and its credit. */
export const WorkspaceBackground = Schema.Struct({
  backgroundImage: Schema.NullOr(Schema.String),
  backgroundAttribution: Schema.NullOr(Schema.String),
  backgroundSourceUrl: Schema.NullOr(Schema.String),
});
export type WorkspaceBackground = Wire<typeof WorkspaceBackground>;

const { id, email, role, permissions, status, expiresAt, createdAt } = WorkspaceInvitation.fields;
const invitationRowFields = { id, email, role, permissions, status, expiresAt, createdAt };

/** `GET /workspaces/:id/invitations`: the pending invitations, without their links. */
export const WorkspaceInvitationList = Schema.Array(Schema.Struct(invitationRowFields));
export type WorkspaceInvitationList = Wire<typeof WorkspaceInvitationList>;

/**
 * `POST /workspaces/:id/invitations`: the invitation created (or renewed) and its
 * link. `mail` says what became of the e-mail to the invitee (#1887): `sent`,
 * `no-mail-server` (no SMTP set up, nothing went out) or `failed` (the mail
 * server refused it). The invitation stands either way; its link can be copied.
 * `renewed`: the address already had a pending invitation, which now has a new
 * link, so a link copied before no longer works.
 */
export const InvitationSent = Schema.Struct({
  invitation: Schema.Struct({ ...invitationRowFields, token: Schema.String }),
  invitationLink: Schema.String,
  mail: Schema.Literals(['sent', 'no-mail-server', 'failed']),
  renewed: Schema.Boolean,
});
export type InvitationSent = Wire<typeof InvitationSent>;

/** `PATCH /workspaces/:id/members/:userId/role`. */
export const MemberRoleUpdated = Schema.Struct({ message: Schema.String, role: WorkspaceRole });
export type MemberRoleUpdated = Wire<typeof MemberRoleUpdated>;

/** `PATCH /workspaces/:id/members/:userId/permissions`. */
export const MemberPermissionsUpdated = Schema.Struct({
  message: Schema.String,
  permissions: Schema.NullOr(WorkspaceMemberPermissions),
});
export type MemberPermissionsUpdated = Wire<typeof MemberPermissionsUpdated>;
