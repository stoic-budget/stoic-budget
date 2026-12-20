import { Controller, Delete, Get, Post, Put } from '@nestjs/common';
import { WorkspaceId, WorkspaceMemberId } from '../../common/decorators/workspace.decorator';
import { WorkspaceAuth } from '../../common/decorators/workspace-auth.decorator';
import { SchemaBody } from '../../common/effect/schema-body';
import { SchemaParams, SchemaQuery } from '../../common/effect/schema-query';
import { SchemaResponse } from '../../common/effect/schema-response';
import { toEnum } from '../../common/effect/to-enum';
import { Permission } from '../../common/enums/permissions.enum';
import { deletedResponse } from '../../common/utils/responses.util';
import {
  CategoriesQuery,
  CategoryItem,
  CategoryList,
  CategoryMergePreview,
  CategoryMergePreviewQuery,
  CategoryMergeResult,
  CategoryParams,
  CategorySummary,
  CategorySummaryQuery,
  CategoryUsageCount,
  CategoryUsageCounts,
  CreateCategoryBody,
  MergeCategoryBody,
  MessageResult,
  UpdateCategoryBody,
  WhatChanged,
} from '../../contracts';
import { CategoryType } from '../../entities/category.entity';
import type { User } from '../../entities/user.entity';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { CategoriesService } from './categories.service';
import { CategoryMergeService } from './category-merge.service';
import { CategorySummaryService } from './category-summary.service';
import { WhatChangedService } from './what-changed.service';

@Controller('categories')
export class CategoriesController {
  constructor(
    private readonly categoriesService: CategoriesService,
    private readonly summaryService: CategorySummaryService,
    private readonly mergeService: CategoryMergeService,
    private readonly whatChangedService: WhatChangedService,
  ) {}

  @Post()
  @WorkspaceAuth(Permission.CATEGORY_CREATE)
  @SchemaResponse(CategoryItem)
  async create(
    @SchemaBody(CreateCategoryBody) createDto: CreateCategoryBody,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
  ) {
    const created = await this.categoriesService.create(workspaceId, user.id, createDto);
    // As the list reads it: with its parent and children, defaults filled.
    return this.categoriesService.findOne(created.id, workspaceId);
  }

  @Get()
  @WorkspaceAuth(Permission.CATEGORY_VIEW)
  @SchemaResponse(CategoryList)
  async findAll(
    @CurrentUser() _user: User,
    @WorkspaceId() workspaceId: string,
    @SchemaQuery(CategoriesQuery) query: CategoriesQuery,
  ) {
    return this.categoriesService.findAll(workspaceId, toEnum(CategoryType, query.type));
  }

  @Get('usage/counts')
  @WorkspaceAuth(Permission.CATEGORY_VIEW)
  @SchemaResponse(CategoryUsageCounts)
  async getWorkspaceUsageCounts(@WorkspaceId() workspaceId: string) {
    return this.categoriesService.getWorkspaceCategoryUsageCounts(workspaceId);
  }

  @Get(':id/usage-count')
  @WorkspaceAuth(Permission.CATEGORY_VIEW)
  @SchemaResponse(CategoryUsageCount)
  async getUsageCount(
    @SchemaParams(CategoryParams) { id }: CategoryParams,
    @WorkspaceId() workspaceId: string,
  ) {
    return this.categoriesService.getCategoryUsageCount(id, workspaceId);
  }

  /** The category page: twelve months of it and its subcategories, counted as the reports count. */
  @Get(':id/summary')
  @WorkspaceAuth(Permission.TRANSACTION_VIEW)
  @SchemaResponse(CategorySummary)
  async summary(
    @SchemaParams(CategoryParams) { id }: CategoryParams,
    @SchemaQuery(CategorySummaryQuery) query: CategorySummaryQuery,
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    return this.summaryService.summary(workspaceId, id, selfMemberId);
  }

  /** What merging this category into another would move, before anything does. */
  @Get(':id/merge-preview')
  @WorkspaceAuth(Permission.CATEGORY_EDIT)
  @SchemaResponse(CategoryMergePreview)
  async mergePreview(
    @SchemaParams(CategoryParams) { id }: CategoryParams,
    @SchemaQuery(CategoryMergePreviewQuery) { intoId }: CategoryMergePreviewQuery,
    @WorkspaceId() workspaceId: string,
  ) {
    return this.mergeService.preview(workspaceId, id, intoId);
  }

  @Post(':id/merge')
  @WorkspaceAuth(Permission.CATEGORY_DELETE)
  @SchemaResponse(CategoryMergeResult)
  async merge(
    @SchemaParams(CategoryParams) { id }: CategoryParams,
    @SchemaBody(MergeCategoryBody) body: MergeCategoryBody,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
  ) {
    return this.mergeService.merge(workspaceId, user.id, id, body);
  }

  /** The Overview card: categories furthest above and below their usual month. */
  @Get('what-changed')
  @WorkspaceAuth(Permission.TRANSACTION_VIEW)
  @SchemaResponse(WhatChanged)
  async whatChanged(
    @WorkspaceId() workspaceId: string,
    @WorkspaceMemberId() selfMemberId: string | null,
  ) {
    return this.whatChangedService.whatChanged(workspaceId, selfMemberId);
  }

  @Get(':id')
  @WorkspaceAuth(Permission.CATEGORY_VIEW)
  @SchemaResponse(CategoryItem)
  async findOne(
    @SchemaParams(CategoryParams) { id }: CategoryParams,
    @CurrentUser() _user: User,
    @WorkspaceId() workspaceId: string,
  ) {
    return this.categoriesService.findOne(id, workspaceId);
  }

  @Put(':id')
  @WorkspaceAuth(Permission.CATEGORY_EDIT)
  @SchemaResponse(CategoryItem)
  async update(
    @SchemaParams(CategoryParams) { id }: CategoryParams,
    @SchemaBody(UpdateCategoryBody) updateDto: UpdateCategoryBody,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
  ) {
    await this.categoriesService.update(id, workspaceId, user.id, updateDto);
    return this.categoriesService.findOne(id, workspaceId);
  }

  @Delete(':id')
  @WorkspaceAuth(Permission.CATEGORY_DELETE)
  @SchemaResponse(MessageResult)
  async remove(
    @SchemaParams(CategoryParams) { id }: CategoryParams,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
  ) {
    await this.categoriesService.remove(id, workspaceId, user.id);
    return deletedResponse('Category');
  }
}
