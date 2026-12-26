import { Module } from '@nestjs/common';
import { IamModule } from '../iam';
import { RegistryController } from './registry.controller';

@Module({
  imports: [IamModule],
  controllers: [RegistryController],
})
export class RegistryModule {}
