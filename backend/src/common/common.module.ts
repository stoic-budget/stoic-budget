import { Global, Module } from '@nestjs/common';
import { MulterModule } from '@nestjs/platform-express';
import { TypeOrmModule } from '@nestjs/typeorm';
import { sharedUploadOptions } from '../config/multer.config';
import { WorkspaceMember } from '../entities/workspace-member.entity';
import { WorkspaceContextGuard } from './guards/workspace-context.guard';

@Global()
@Module({
  // Exported from this global module, so every FileInterceptor and
  // FilesInterceptor in the app starts from these options.
  imports: [
    TypeOrmModule.forFeature([WorkspaceMember]),
    MulterModule.register(sharedUploadOptions),
  ],
  providers: [WorkspaceContextGuard],
  exports: [WorkspaceContextGuard, MulterModule],
})
export class CommonModule {}
