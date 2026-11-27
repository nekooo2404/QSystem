import { Module } from '@nestjs/common';
import { AuditService } from '../common/audit.service';
import { IamModule } from '../iam/iam.module';
import { OrgModule } from '../org/org.module';
import { SocialChatController } from './social-chat.controller';
import { SocialChatGateway } from './social-chat.gateway';
import { SocialChatService } from './social-chat.service';
import { SocialExtrasController } from './social-extras.controller';
import { SocialExtrasService } from './social-extras.service';
import { SocialMediaAdapter } from './social-media.adapter';
import { SocialController } from './social.controller';
import { SocialService } from './social.service';

@Module({
  imports: [IamModule, OrgModule],
  controllers: [SocialController, SocialChatController, SocialExtrasController],
  providers: [
    SocialService,
    SocialMediaAdapter,
    AuditService,
    SocialChatGateway,
    SocialChatService,
    SocialExtrasService,
  ],
})
export class SocialModule {}
