import { Module } from '@nestjs/common';
import { IamModule } from '../../iam';
import { AssetController } from './asset.controller';
import { AssetService } from './asset.service';

@Module({
  imports: [IamModule],
  controllers: [AssetController],
  providers: [AssetService],
  exports: [AssetService],
})
export class AssetModule {}
