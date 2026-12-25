import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Integration, User, Workspace, WorkspaceInvitation, WorkspaceMember } from '../../entities';
import { ApplicationSettingsModule } from '../application-settings/application-settings.module';
import { AuditModule } from '../audit/audit.module';
import { BackupsModule } from '../backups/backups.module';
import { BalanceModule } from '../balance/balance.module';
import { CategoriesModule } from '../categories/categories.module';
import { MailerModule } from '../mailer/mailer.module';
import { TaxModule } from '../tax/tax.module';
import { DemoWorkspaceService } from './demo-workspace/demo-workspace.service';
import { InvitationMailService } from './invitation-mail.service';
import { LastWorkspaceSubscriber } from './last-workspace.subscriber';
import { WorkspaceBackgroundsController } from './workspace-backgrounds.controller';
import { WorkspaceBackgroundsService } from './workspace-backgrounds.service';
import { WorkspaceFilesRemovalSubscriber } from './workspace-files-removal.subscriber';
import { WorkspaceMemberLocaleController } from './workspace-member-locale.controller';
import { WorkspaceMemberLocaleService } from './workspace-member-locale.service';
import { WorkspacesController } from './workspaces.controller';
import { WorkspacesService } from './workspaces.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Workspace, WorkspaceMember, WorkspaceInvitation, User, Integration]),
    ApplicationSettingsModule,
    AuditModule,
    BackupsModule,
    BalanceModule,
    CategoriesModule,
    MailerModule,
    TaxModule,
  ],
  providers: [
    WorkspacesService,
    InvitationMailService,
    WorkspaceBackgroundsService,
    WorkspaceMemberLocaleService,
    DemoWorkspaceService,
    WorkspaceFilesRemovalSubscriber,
    LastWorkspaceSubscriber,
  ],
  // Backgrounds first: its literal `backgrounds/...` paths must not be read as a workspace id.
  controllers: [
    WorkspaceBackgroundsController,
    WorkspaceMemberLocaleController,
    WorkspacesController,
  ],
  exports: [WorkspacesService],
})
export class WorkspacesModule {}
