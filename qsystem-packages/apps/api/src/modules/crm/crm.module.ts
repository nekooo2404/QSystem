import { Module } from '@nestjs/common';
import { IamModule } from '../../iam';
import { CrmController } from './crm.controller';
import { CrmSalesMarketingController } from './crm-sales-marketing.controller';
import { CrmSalesMarketingService } from './crm-sales-marketing.service';
import { CrmService } from './crm.service';

@Module({
  imports: [IamModule],
  controllers: [CrmController, CrmSalesMarketingController],
  providers: [CrmService, CrmSalesMarketingService],
  exports: [CrmService, CrmSalesMarketingService],
})
export class CrmModule {}
