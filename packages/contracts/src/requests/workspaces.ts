import * as Schema from 'effect/Schema';
import * as Struct from 'effect/Struct';
import { BooleanInput, Email, optionalNullable } from '../common/requests';
import type { Wire } from '../common/wire';
import { MonthStartSetting } from '../workspaces/pay-periods';
import { AppLocale } from './users';

export const CreateWorkspaceBody = Schema.Struct({
  name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(255)),
  description: optionalNullable(Schema.String.check(Schema.isMaxLength(500))),
  icon: optionalNullable(Schema.String.check(Schema.isMaxLength(50))),
  color: optionalNullable(Schema.String.check(Schema.isMaxLength(7))),
  backgroundImage: optionalNullable(Schema.String.check(Schema.isMaxLength(255))),
  currency: optionalNullable(Schema.String.check(Schema.isMaxLength(10))),
  /** Home hides the business pages from the navigation; business is the default. */
  profile: optionalNullable(Schema.Literals(['home', 'business'])),
});
export type CreateWorkspaceBody = Wire<typeof CreateWorkspaceBody>;

/**
 * `POST /workspaces/demo`: the caller's demo workspace, made on first call.
 * The client sends the name in the user's language; the data is fixed.
 */
export const CreateDemoWorkspaceBody = Schema.Struct({
  name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
});
export type CreateDemoWorkspaceBody = Wire<typeof CreateDemoWorkspaceBody>;

export const WorkspaceProcessingInput = Schema.Struct({
  /** 0 categorises almost everything, 1 only exact matches. */
  categorizationThreshold: optionalNullable(
    Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
  ),
  duplicateResolution: optionalNullable(
    Schema.Literals(['skip', 'force_import', 'mark_duplicate']),
  ),
  merchantLearning: optionalNullable(Schema.Boolean),
});
export type WorkspaceProcessingInput = Wire<typeof WorkspaceProcessingInput>;

/**
 * Which plugins and integrations are switched on; a missing key leaves that
 * switch as it is. An integration switched off keeps its saved settings.
 */
export const WorkspacePluginsInput = Schema.Struct({
  webhooks: optionalNullable(Schema.Boolean),
  mcp: optionalNullable(Schema.Boolean),
  aiAssistant: optionalNullable(Schema.Boolean),
  smtp: optionalNullable(Schema.Boolean),
  imap: optionalNullable(Schema.Boolean),
  bankSync: optionalNullable(Schema.Boolean),
  peppol: optionalNullable(Schema.Boolean),
  telegram: optionalNullable(Schema.Boolean),
});
export type WorkspacePluginsInput = Wire<typeof WorkspacePluginsInput>;

const isTimeZoneName = Schema.makeFilter<string>(value => {
  try {
    // The runtime also takes offsets ("+01:00") and legacy abbreviations ("EST"): neither is an
    // IANA region, and an offset would not follow daylight saving. Only "UTC" is bare.
    if (value !== 'UTC' && !value.includes('/')) throw new Error('not an IANA region');
    new Intl.DateTimeFormat('en-CA', { timeZone: value });
    return true;
  } catch {
    return 'Expected an IANA time zone such as Europe/Berlin';
  }
});

/** An IANA zone name (`Europe/Berlin`), as the runtime knows it. */
export const TimeZoneName = Schema.String.check(Schema.isMaxLength(64), isTimeZoneName);

export const UpdateWorkspaceBody = CreateWorkspaceBody.mapFields(
  Struct.map(optionalNullable),
).mapFields(
  Struct.assign({
    isFavorite: optionalNullable(Schema.Boolean),
    /** How this workspace categorises and de-duplicates incoming data. */
    processing: optionalNullable(WorkspaceProcessingInput),
    /** Owners and admins switch plugins on and off for the whole workspace. */
    plugins: optionalNullable(WorkspacePluginsInput),
    /** The day the workspace's month starts on. */
    monthStart: optionalNullable(MonthStartSetting),
    /** The zone the workspace's calendar days are cut in (`settings.timeZone`). */
    timeZone: optionalNullable(TimeZoneName),
  }),
);
export type UpdateWorkspaceBody = Wire<typeof UpdateWorkspaceBody>;

export const WorkspaceMemberPermissionsInput = Schema.Struct({
  canEditStatements: optionalNullable(Schema.Boolean),
  canEditCustomTables: optionalNullable(Schema.Boolean),
  canEditCategories: optionalNullable(Schema.Boolean),
  canEditDataEntry: optionalNullable(Schema.Boolean),
  canShareFiles: optionalNullable(Schema.Boolean),
});
export type WorkspaceMemberPermissionsInput = Wire<typeof WorkspaceMemberPermissionsInput>;

export const InviteMemberBody = Schema.Struct({
  email: Email,
  /** No `owner`: ownership moves only by transfer (`PATCH …/members/:userId/role`). */
  role: optionalNullable(Schema.Literals(['admin', 'member', 'viewer', 'accountant'])),
  permissions: optionalNullable(WorkspaceMemberPermissionsInput),
});
export type InviteMemberBody = Wire<typeof InviteMemberBody>;

export const UpdateMemberRoleBody = Schema.Struct({
  role: Schema.Literals(['owner', 'admin', 'member', 'viewer', 'accountant']),
});
export type UpdateMemberRoleBody = Wire<typeof UpdateMemberRoleBody>;

export const MemberPermissionsInput = Schema.Struct({
  canEditStatements: optionalNullable(Schema.Boolean),
  canEditCustomTables: optionalNullable(Schema.Boolean),
  canEditCategories: optionalNullable(Schema.Boolean),
  canEditDataEntry: optionalNullable(Schema.Boolean),
  canShareFiles: optionalNullable(Schema.Boolean),
});
export type MemberPermissionsInput = Wire<typeof MemberPermissionsInput>;

/**
 * Replaces a member's toggles wholesale: a key left out is a right not granted,
 * because a missing toggle means "no" everywhere in the authz table.
 */
export const UpdateMemberPermissionsBody = Schema.Struct({
  permissions: MemberPermissionsInput,
});
export type UpdateMemberPermissionsBody = Wire<typeof UpdateMemberPermissionsBody>;

export const AcceptInvitationBody = Schema.Struct({
  token: Schema.String,
});
export type AcceptInvitationBody = Wire<typeof AcceptInvitationBody>;

/** `PUT /workspaces/:id/background`: a searched photo to copy in as the background. */
export const SetWorkspaceBackgroundBody = Schema.Struct({
  /**
   * An Openverse image id, as returned by the search. A uuid, which is also
   * what makes it safe to put in the upstream path: it cannot carry a host.
   */
  photoId: Schema.String.check(Schema.isUUID()),
});
export type SetWorkspaceBackgroundBody = Wire<typeof SetWorkspaceBackgroundBody>;

/** `PUT /workspaces/:id/locale`: the caller's interface language in this workspace. */
export const SetMyWorkspaceLocaleBody = Schema.Struct({ locale: AppLocale });
export type SetMyWorkspaceLocaleBody = Wire<typeof SetMyWorkspaceLocaleBody>;

// Route parameters. Workspaces, members (users), invitations and versions all
// have uuid keys; an invitation token is a value of its own and stays a string.

const RowId = Schema.String.check(Schema.isUUID());

/** `/workspaces/:id` and the routes under it. */
export const WorkspaceIdParams = Schema.Struct({ id: RowId });
export type WorkspaceIdParams = Wire<typeof WorkspaceIdParams>;

/**
 * `DELETE /workspaces/:id`: also remove the archives this app sent to the
 * workspace's WebDAV backup folder. Off unless asked: the folder is the owner's.
 */
export const DeleteWorkspaceQuery = Schema.Struct({
  deleteRemoteBackups: Schema.optional(BooleanInput),
});
export type DeleteWorkspaceQuery = Wire<typeof DeleteWorkspaceQuery>;

/** `/workspaces/:id/members/:userId`, its role and permissions. */
export const WorkspaceMemberParams = Schema.Struct({ id: RowId, userId: RowId });
export type WorkspaceMemberParams = Wire<typeof WorkspaceMemberParams>;

/** `DELETE /workspaces/:id/invitations/:invitationId`. */
export const WorkspaceInvitationParams = Schema.Struct({ id: RowId, invitationId: RowId });
export type WorkspaceInvitationParams = Wire<typeof WorkspaceInvitationParams>;

/** `DELETE /workspaces/members/:userId`: the caller's current workspace. */
export const CurrentWorkspaceMemberParams = Schema.Struct({ userId: RowId });
export type CurrentWorkspaceMemberParams = Wire<typeof CurrentWorkspaceMemberParams>;

/** `/workspaces/invitations/:token` and its accept. */
export const InvitationTokenParams = Schema.Struct({ token: Schema.String });
export type InvitationTokenParams = Wire<typeof InvitationTokenParams>;

/** `GET /workspaces/backgrounds/preview/:photoId`: an Openverse image id, a uuid. */
export const BackgroundPreviewParams = Schema.Struct({ photoId: RowId });
export type BackgroundPreviewParams = Wire<typeof BackgroundPreviewParams>;

/** `/versions/:id/open`, `/versions/:id/copy`. */
export const WorkspaceVersionParams = Schema.Struct({ id: RowId });
export type WorkspaceVersionParams = Wire<typeof WorkspaceVersionParams>;
