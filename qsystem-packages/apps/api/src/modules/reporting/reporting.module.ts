import { Module } from '@nestjs/common';
import { IamModule } from '../../iam/iam.module';
import { HrmModule } from '../hrm/hrm.module';
import { ReportingController } from './reporting.controller';
import { ReportingService } from './reporting.service';

@Module({
  imports: [IamModule, HrmModule],
  controllers: [ReportingController],
  providers: [ReportingService],
  exports: [ReportingService],
})
export class ReportingModule {}
