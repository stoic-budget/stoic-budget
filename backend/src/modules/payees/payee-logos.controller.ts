import {
  BadRequestException,
  Controller,
  Delete,
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { WorkspaceId } from '../../common/decorators/workspace.decorator';
import { WorkspaceAuth } from '../../common/decorators/workspace-auth.decorator';
import { SchemaBody } from '../../common/effect/schema-body';
import { SchemaParams } from '../../common/effect/schema-query';
import { SchemaResponse } from '../../common/effect/schema-response';
import { Permission } from '../../common/enums/permissions.enum';
import { appError } from '../../common/errors/app-error';
import { PayeeLogo, PayeeParams, SetPayeeWebsiteBody } from '../../contracts';
import type { User } from '../../entities/user.entity';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import {
  PAYEE_LOGO_MAX_BYTES,
  PAYEE_LOGO_MIME_TYPES,
  PayeeLogosService,
} from './payee-logos.service';

/** A payee's own logo: a website whose icon stands for it, or an uploaded picture. */
@Controller('payees/:id')
export class PayeeLogosController {
  constructor(private readonly logos: PayeeLogosService) {}

  @Put('website')
  @WorkspaceAuth(Permission.TRANSACTION_EDIT)
  @SchemaResponse(PayeeLogo)
  async setWebsite(
    @SchemaParams(PayeeParams) { id }: PayeeParams,
    @SchemaBody(SetPayeeWebsiteBody) { website }: SetPayeeWebsiteBody,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
  ) {
    return this.logos.setWebsite(workspaceId, user.id, id, website);
  }

  @Put('logo')
  @WorkspaceAuth(Permission.TRANSACTION_EDIT)
  @UseInterceptors(
    FileInterceptor('logo', {
      storage: memoryStorage(),
      limits: { fileSize: PAYEE_LOGO_MAX_BYTES, files: 1 },
      fileFilter: (_req, file, done) =>
        PAYEE_LOGO_MIME_TYPES.includes(file.mimetype)
          ? done(null, true)
          : done(
              new BadRequestException(
                appError('FILE_TYPE_NOT_ALLOWED', { mimetype: file.mimetype }),
              ),
              false,
            ),
    }),
  )
  @SchemaResponse(PayeeLogo)
  async setPicture(
    @SchemaParams(PayeeParams) { id }: PayeeParams,
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
  ) {
    if (!file) {
      throw new BadRequestException(appError('FILE_NOT_UPLOADED'));
    }
    return this.logos.setPicture(workspaceId, user.id, id, file);
  }

  @Delete('logo')
  @WorkspaceAuth(Permission.TRANSACTION_EDIT)
  @SchemaResponse(PayeeLogo)
  async removePicture(
    @SchemaParams(PayeeParams) { id }: PayeeParams,
    @CurrentUser() user: User,
    @WorkspaceId() workspaceId: string,
  ) {
    return this.logos.removePicture(workspaceId, user.id, id);
  }
}
