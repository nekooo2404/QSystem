import { Module } from '@nestjs/common';
import { AbilitiesFactory } from '../common/abilities.factory';
import { IamModule } from '../iam';
import { SearchController } from './search.controller';
import { MEILI_CONFIG, SearchService, meiliConfigFromEnv } from './search.service';
import { SearchSyncWorker } from './sync.worker';

/**
 * SearchModule (Task 7): scoped search over Meilisearch (shared REST client
 * in search.service.ts, plain fetch — R20, no SDK) plus the manual sync
 * worker that indexes `files` into the `documents` index.
 *
 * The Meili config provider reads env at construction (dev-only fallbacks
 * are visible in search.service.ts); nothing credential-shaped is hardcoded
 * as the primary path.
 */
@Module({
  imports: [IamModule],
  controllers: [SearchController],
  providers: [
    AbilitiesFactory,
    SearchService,
    SearchSyncWorker,
    { provide: MEILI_CONFIG, useFactory: meiliConfigFromEnv },
  ],
  exports: [SearchService, SearchSyncWorker],
})
export class SearchModule {}
