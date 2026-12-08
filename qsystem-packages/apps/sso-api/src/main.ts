import 'dotenv/config';
import 'reflect-metadata';
import cookieParser from 'cookie-parser';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { SsoAppModule } from './app.module';
import { getSsoConfig } from './config/sso.config';
import { applySsoHttpHardening, validateSsoRuntimeEnv } from './security/http-hardening';

async function bootstrap() {
  validateSsoRuntimeEnv();
  const cfg = getSsoConfig();
  const app = await NestFactory.create<NestExpressApplication>(SsoAppModule, { bodyParser: false });
  applySsoHttpHardening(app);
  app.use(cookieParser());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: false,
      transform: true,
    }),
  );
  app.enableShutdownHooks();

  await app.listen(cfg.port);
  console.log(`QSystem SSO API listening on ${cfg.issuer} (port ${cfg.port})`);
}

void bootstrap();
