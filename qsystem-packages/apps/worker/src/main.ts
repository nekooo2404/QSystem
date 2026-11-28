import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import {
  BackgroundJobsService,
  NotifyWorker,
  OutboxEventDispatcher,
  WorkerRuntimeModule,
  validateRuntimeEnv,
} from 'api';
import { WorkerRunner } from './worker-runner';

async function bootstrap(): Promise<void> {
  // Standalone worker owns the polling loop — disable any embedded timer in NotifyWorker.
  process.env.API_EMBEDDED_WORKERS = 'false';
  validateRuntimeEnv();

  const ctx = await NestFactory.createApplicationContext(WorkerRuntimeModule);
  ctx.enableShutdownHooks();

  const dispatcher = ctx.get(OutboxEventDispatcher);
  const notifyWorker = ctx.get(NotifyWorker);
  const jobs = ctx.get(BackgroundJobsService);

  const runner = new WorkerRunner(dispatcher, notifyWorker, jobs);
  runner.start();

  const shutdown = async (signal: string) => {
    // eslint-disable-next-line no-console
    console.log(JSON.stringify({ timestamp: new Date().toISOString(), level: 'info', type: 'worker_signal', signal }));
    await runner.stop();
    await ctx.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

void bootstrap();
