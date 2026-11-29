import { Module } from '@nestjs/common';
import { IamModule } from '../../iam';
import { HrmModule } from '../hrm';
import { ReportingController } from './reporting.controller';
import { ReportingService } from './reporting.service';

@Module({
  imports: [IamModule, HrmModule],
  controllers: [ReportingController],
  providers: [ReportingService],
  exports: [ReportingService],
})
export class ReportingModule {}
