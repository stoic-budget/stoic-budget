import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { WorkspaceRole } from '../../entities/workspace-member.entity';
import type { AuthenticatedRequest } from '../interfaces/authenticated-request.interface';

export const WorkspaceId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string | undefined => {
    const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    return request.workspace?.id;
  },
);

/** The caller's own membership id in the current workspace; what `owner=me` resolves to. */
export const WorkspaceMemberId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string | null => {
    const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    return request.workspaceMemberId ?? null;
  },
);

/** The caller's role in the current workspace, as `WorkspaceContextGuard` found it. */
export const CurrentWorkspaceRole = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): WorkspaceRole | null => {
    const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    return request.workspaceRole ?? null;
  },
);
