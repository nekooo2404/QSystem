import { Global, Module, Provider } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AuditService } from '../common/audit.service';
import { IamModule } from '../iam/iam.module';
import { AbilitiesFactory } from '../org/abilities.factory';
import { SearchModule } from '../search/search.module';
import { CacheService } from './cache/cache.service';
import { IdempotencyInterceptor } from './http/idempotency.interceptor';
import { OpenApiController } from './http/openapi.controller';
import { MetricsController } from './observability/metrics.controller';
import { MetricsInterceptor } from './observability/metrics.interceptor';
import { MetricsService } from './observability/metrics.service';
import { BackgroundJobsController } from './queue/background-jobs.controller';
import { BackgroundJobsService } from './queue/background-jobs.service';
import { AuditEventConsumer } from './queue/consumers/audit-event.consumer';
import { NotifyEventConsumer } from './queue/consumers/notify-event.consumer';
import { ReportingEventConsumer } from './queue/consumers/reporting-event.consumer';
import { SearchEventConsumer } from './queue/consumers/search-event.consumer';
import {
  DOMAIN_EVENT_CONSUMERS_TOKEN,
  OutboxEventDispatcher,
} from './queue/event-dispatcher.service';
import { OutboxService, QUEUE_DRIVER_TOKEN } from './queue/outbox.service';
import type { DomainEventConsumer, QueueDriver } from './queue/queue.types';

const postgresOutboxDriver: QueueDriver = {
  driverName: 'postgres-outbox',
};

@Global()
@Module({
  imports: [IamModule, SearchModule],
  controllers: [OpenApiController, BackgroundJobsController, MetricsController],
  providers: [
    AuditService,
    AbilitiesFactory,
    MetricsService,
    CacheService,
    { provide: QUEUE_DRIVER_TOKEN, useValue: postgresOutboxDriver },
    OutboxService,
    NotifyEventConsumer,
    AuditEventConsumer,
    SearchEventConsumer,
    ReportingEventConsumer,
    {
      provide: DOMAIN_EVENT_CONSUMERS_TOKEN,
      useFactory(
        notify: NotifyEventConsumer,
        audit: AuditEventConsumer,
        search: SearchEventConsumer,
        reporting: ReportingEventConsumer,
      ): DomainEventConsumer[] {
        return [notify, audit, search, reporting];
      },
      inject: [
        NotifyEventConsumer,
        AuditEventConsumer,
        SearchEventConsumer,
        ReportingEventConsumer,
      ],
    },
    OutboxEventDispatcher,
    BackgroundJobsService,
    { provide: APP_INTERCEPTOR, useClass: MetricsInterceptor },
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
  ] satisfies Provider[],
  exports: [
    AuditService,
    AbilitiesFactory,
    MetricsService,
    CacheService,
    OutboxService,
    OutboxEventDispatcher,
    BackgroundJobsService,
    NotifyEventConsumer,
    AuditEventConsumer,
    SearchEventConsumer,
    ReportingEventConsumer,
  ],
})
export class InfrastructureModule {}
