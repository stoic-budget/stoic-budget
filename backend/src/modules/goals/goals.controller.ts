import {
  Controller,
  Delete,
  Get,
  Headers,
  Patch,
  Post,
  Put,
  Req,
  Res,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ApiOperation, ApiResponse } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import { assertApiKeyScopes } from '../../common/authz/request-permissions';
import { WorkspaceId, WorkspaceMemberId } from '../../common/decorators/workspace.decorator';
import { WorkspaceAuth } from '../../common/decorators/workspace-auth.decorator';
import { SchemaBody } from '../../common/effect/schema-body';
import { SchemaParams, SchemaQuery } from '../../common/effect/schema-query';
import { SchemaResponse } from '../../common/effect/schema-response';
import { Permission } from '../../common/enums/permissions.enum';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import type { AuthenticatedRequest } from '../../common/interfaces/authenticated-request.interface';
import { IdempotencyService } from '../../common/services/idempotency.service';
import { deletedResponse } from '../../common/utils/responses.util';
import {
  CreateContributionBody,
  CreateGoalBody,
  CreateGoalItemBody,
  GoalContributionParams,
  GoalCoverPresets,
  GoalCoverPreviewParams,
  GoalCoverSearchPage,
  GoalDetail,
  GoalFlowResponse,
  GoalItemParams,
  GoalItemsResponse,
  GoalListAnswer,
  GoalMonthQuery,
  GoalParams,
  GoalPlanResponse,
  GoalWithProgress,
  MessageResult,
  SearchCoversQuery,
  SetGoalCoverBody,
  UpdateGoalBody,
  UpdateGoalItemBody,
} from '../../contracts';
import type { User } from '../../entities/user.entity';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { GoalAccountVisibilityInterceptor } from './goal-account-visibility';
import { GOAL_COVER_PRESETS } from './goal-cover.constants';
import { GoalCoversService } from './goal-covers.service';
import { GoalFlowService } from './goal-flow.service';
import { GoalItemsService } from './goal-items.service';
import { GoalPaceService } from './goal-pace.service';
import { GoalPurchaseInterceptor } from './goal-purchase.interceptor';
import { GoalsService } from './goals.service';

// A key without `wallet.view` sees no followed account's name or balance.
@UseInterceptors(GoalAccountVisibilityInterceptor, GoalPurchaseInterceptor)
@Controller('goals')
export class GoalsController {
  constructor(
    private readonly goalsService: GoalsService,
    private readonly goalFlowService: GoalFlowService,
    private readonly goalItemsService: GoalItemsService,
    private readonly goalPaceService: GoalPaceService,
    private readonly goalCoversService: GoalCoversService,
    private readonly idempotencyService: IdempotencyService,
  ) {}

  /**
   * The bundled covers, so the picker has something to show before anyone
   * types — and still has something to show when the photo search is out of
   * allowance. Declared before every `:id` route so "covers" is never read as
   * a goal id.
   */
  @Get('covers/presets')
  @WorkspaceAuth(Permission.GOAL_VIEW)
  @ApiOperation({ summary: 'Bundled goal cover ids' })
  @ApiResponse({ status: 200, description: 'The preset ids the client can draw' })
  @SchemaResponse(GoalCoverPresets)
  listCoverPresets() {
    return { presets: GOAL_COVER_PRESETS };
  }

  @Get('covers/search')
  @WorkspaceAuth(Permission.GOAL_VIEW)
  @ApiOperation({ summary: 'Search Openverse for a goal cover photo' })
  @ApiResponse({ status: 200, description: 'A page of results with their credit lines' })
  @ApiResponse({ status: 502, description: 'The image search did not answer' })
  @ApiResponse({ status: 503, description: 'The daily search allowance is used up' })
  @SchemaResponse(GoalCoverSearchPage)
  async searchCovers(@SchemaQuery(SearchCoversQuery) query: SearchCoversQuery) {
    return this.goalCoversService.search(query.q, query.page ?? 1);
  }

  /**
   * A search result's thumbnail, proxied. One grid of results is 18 image
   * requests, which the API-wide limit is not sized for.
   */
  // Signed-in users only, but no workspace scope: an Openverse thumbnail is a
  // public picture and carries no tenant data. It also cannot have one — an
  // <img> tag cannot send the x-workspace-id header the workspace guard reads.
  @Get('covers/preview/:photoId')
  @UseGuards(JwtAuthGuard)
  @SkipThrottle()
  @ApiOperation({ summary: 'Thumbnail for a search result' })
  @ApiResponse({ status: 200, description: 'A raster image' })
  @ApiResponse({ status: 404, description: 'No such image upstream' })
  async getCoverPreview(
    @SchemaParams(GoalCoverPreviewParams) { photoId }: GoalCoverPreviewParams,
    @Res() res: Response,
  ) {
    const image = await this.goalCoversService.getThumbnail(photoId);
    // private: the response sits behind the session cookie.
    res.setHeader('Cache-Control', 'private, max-age=604800');
    res.setHeader('Content-Type', image.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(image.body);
  }

  @Post()
  @WorkspaceAuth(Permission.GOAL_CREATE)
  @SchemaResponse(GoalWithProgress)
  async create(
    @SchemaBody(CreateGoalBody) createDto: CreateGoalBody,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
    @Req() req: AuthenticatedRequest,
  ) {
    assertMayLink(createDto.walletId, req);
    return this.goalsService.create(workspaceId, user.id, createDto, selfMemberId);
  }

  @Get()
  @WorkspaceAuth(Permission.GOAL_VIEW)
  @SchemaResponse(GoalListAnswer)
  async findAll(
    @WorkspaceId() workspaceId: string,
    @SchemaQuery(GoalMonthQuery) query: GoalMonthQuery,
  ) {
    return this.goalsService.findAll(workspaceId, query.month);
  }

  /**
   * Plan versus actual for one goal. Reads budget limits as well as spending,
   * so it asks for both permissions; the guard requires all of them.
   */
  @Get(':id/flow')
  @WorkspaceAuth(Permission.GOAL_VIEW, Permission.BUDGET_VIEW)
  @SchemaResponse(GoalFlowResponse)
  async getFlow(
    @SchemaParams(GoalParams) { id }: GoalParams,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
    @SchemaQuery(GoalMonthQuery) query: GoalMonthQuery,
  ) {
    return this.goalFlowService.getFlow(id, workspaceId, query.month, undefined, selfMemberId);
  }

  /**
   * Whether the goal is reachable, and on what terms. Reads budget limits to
   * work out free cash flow, so it asks for both permissions.
   */
  @Get(':id/plan')
  @WorkspaceAuth(Permission.GOAL_VIEW, Permission.BUDGET_VIEW)
  @SchemaResponse(GoalPlanResponse)
  async getPlan(@SchemaParams(GoalParams) { id }: GoalParams, @WorkspaceId() workspaceId: string) {
    const { plan, verdict } = await this.goalPaceService.assess(id, workspaceId);
    return { ...plan, verdict };
  }

  /** The goal's cost breakdown: what the move is made of, line by line. */
  @Get(':id/items')
  @WorkspaceAuth(Permission.GOAL_VIEW)
  @SchemaResponse(GoalItemsResponse)
  async listItems(
    @SchemaParams(GoalParams) { id }: GoalParams,
    @WorkspaceId() workspaceId: string,
  ) {
    return this.goalItemsService.list(id, workspaceId);
  }

  @Post(':id/items')
  @WorkspaceAuth(Permission.GOAL_EDIT)
  @SchemaResponse(GoalItemsResponse)
  async createItem(
    @SchemaParams(GoalParams) { id }: GoalParams,
    @SchemaBody(CreateGoalItemBody) itemDto: CreateGoalItemBody,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
  ) {
    return this.goalItemsService.create(id, workspaceId, user.id, itemDto);
  }

  @Patch(':id/items/:itemId')
  @WorkspaceAuth(Permission.GOAL_EDIT)
  @SchemaResponse(GoalItemsResponse)
  async updateItem(
    @SchemaParams(GoalItemParams) { id, itemId }: GoalItemParams,
    @SchemaBody(UpdateGoalItemBody) itemDto: UpdateGoalItemBody,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
  ) {
    return this.goalItemsService.update(id, itemId, workspaceId, user.id, itemDto);
  }

  @Delete(':id/items/:itemId')
  @WorkspaceAuth(Permission.GOAL_EDIT)
  @SchemaResponse(GoalItemsResponse)
  async removeItem(
    @SchemaParams(GoalItemParams) { id, itemId }: GoalItemParams,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
  ) {
    return this.goalItemsService.remove(id, itemId, workspaceId, user.id);
  }

  /** Full replacement of the cover: one preset id, or one photo id, never both. */
  @Put(':id/cover')
  @WorkspaceAuth(Permission.GOAL_EDIT)
  @ApiOperation({ summary: "Set a goal's cover" })
  @ApiResponse({ status: 200, description: 'The goal, with its new cover' })
  @ApiResponse({ status: 400, description: 'Neither or both of preset and photoId were sent' })
  @SchemaResponse(GoalDetail)
  async setCover(
    @SchemaParams(GoalParams) { id }: GoalParams,
    @SchemaBody(SetGoalCoverBody) coverDto: SetGoalCoverBody,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
  ) {
    const goal = await this.goalCoversService.setCover(id, workspaceId, user.id, coverDto);
    return this.goalsService.findOne(goal.id, workspaceId);
  }

  @Delete(':id/cover')
  @WorkspaceAuth(Permission.GOAL_EDIT)
  @ApiOperation({ summary: "Remove a goal's cover" })
  @ApiResponse({ status: 200, description: 'The goal, with no cover' })
  @SchemaResponse(GoalDetail)
  async removeCover(
    @SchemaParams(GoalParams) { id }: GoalParams,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
  ) {
    const goal = await this.goalCoversService.clearCover(id, workspaceId, user.id);
    return this.goalsService.findOne(goal.id, workspaceId);
  }

  @Get(':id')
  @WorkspaceAuth(Permission.GOAL_VIEW)
  @SchemaResponse(GoalDetail)
  async findOne(@SchemaParams(GoalParams) { id }: GoalParams, @WorkspaceId() workspaceId: string) {
    return this.goalsService.findOne(id, workspaceId);
  }

  @Put(':id')
  @WorkspaceAuth(Permission.GOAL_EDIT)
  @SchemaResponse(GoalWithProgress)
  async update(
    @SchemaParams(GoalParams) { id }: GoalParams,
    @SchemaBody(UpdateGoalBody) updateDto: UpdateGoalBody,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
    @Req() req: AuthenticatedRequest,
  ) {
    assertMayLink(updateDto.walletId, req);
    return this.goalsService.update(id, workspaceId, user.id, updateDto, selfMemberId);
  }

  @Delete(':id')
  @WorkspaceAuth(Permission.GOAL_DELETE)
  @SchemaResponse(MessageResult)
  async remove(
    @SchemaParams(GoalParams) { id }: GoalParams,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
  ) {
    await this.goalsService.remove(id, workspaceId, user.id);
    return deletedResponse('Goal');
  }

  /** Send `idempotency-key`: a second Save of the same form answers the first, not a second contribution. */
  @Post(':id/contributions')
  @WorkspaceAuth(Permission.GOAL_EDIT)
  @SchemaResponse(GoalDetail)
  async addContribution(
    @SchemaParams(GoalParams) { id }: GoalParams,
    @SchemaBody(CreateContributionBody) contributionDto: CreateContributionBody,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    const key = idempotencyKey ? `goal-contribution:${id}:${idempotencyKey}` : null;
    const { data } = await this.idempotencyService.once(key, user.id, workspaceId, () =>
      this.goalsService.addContribution(id, workspaceId, user.id, contributionDto),
    );
    return data;
  }

  @Delete(':id/contributions/:contributionId')
  @WorkspaceAuth(Permission.GOAL_EDIT)
  @SchemaResponse(GoalDetail)
  async removeContribution(
    @SchemaParams(GoalContributionParams) { id, contributionId }: GoalContributionParams,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
  ) {
    return this.goalsService.removeContribution(id, contributionId, workspaceId, user.id);
  }
}

/** Following an account reads it, so a scoped key needs `wallet.view` to set one. */
function assertMayLink(walletId: string | null | undefined, req: AuthenticatedRequest): void {
  if (walletId) {
    assertApiKeyScopes([Permission.WALLET_VIEW], req.apiKey);
  }
}
