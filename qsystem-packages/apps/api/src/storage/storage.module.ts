import { Module } from '@nestjs/common';
import { AbilitiesFactory } from '../common/abilities.factory';
import { IamModule } from '../iam';
import { SearchModule } from '../search';
import { StorageController } from './storage.controller';
import { StorageService } from './storage.service';

/**
 * StorageModule (Task 7): presigned-URL storage over S3 (RustFS dev,
 * MinIO-compatible) with `files` metadata kept scoped via PrismaService.
 *
 * No S3 SDK (R20): SigV4 presigning lives in sigv4.ts on node:crypto.
 */
@Module({
  imports: [IamModule, SearchModule],
  controllers: [StorageController],
  providers: [StorageService, AbilitiesFactory],
  exports: [StorageService],
})
export class StorageModule {}
