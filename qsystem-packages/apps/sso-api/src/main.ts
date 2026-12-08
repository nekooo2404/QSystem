import 'dotenv/config';
import 'reflect-metadata';
import cookieParser from 'cookie-parser';
import { NestFactory } from '@nestjs/core';
import { SsoAppModule } from './app.module';
import { getSsoConfig } from './config/sso.config';

async function bootstrap() {
  const cfg = getSsoConfig();
  const app = await NestFactory.create(SsoAppModule);
  app.use(cookieParser());
  app.enableCors({
    origin: cfg.corsOrigins,
    credentials: true,
  });

  await app.listen(cfg.port);
  console.log(`QSystem SSO API listening on ${cfg.issuer} (port ${cfg.port})`);
}

void bootstrap();
