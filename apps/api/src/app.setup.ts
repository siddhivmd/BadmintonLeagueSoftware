import { RequestMethod, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { env } from './config/env.js';
import { AllExceptionsFilter } from './common/http/http-exception.filter.js';
import { ResponseInterceptor } from './common/http/response.interceptor.js';

/** Shared by main.ts and e2e tests so tests exercise the real HTTP pipeline. */
export function configureApp(app: NestExpressApplication) {
  const config = env();
  // Uploaded images keep their /uploads/... URLs, outside the API prefix.
  app.setGlobalPrefix('api/v1', { exclude: [{ path: 'uploads/:folder/:name', method: RequestMethod.GET }] });
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({ origin: config.webOrigin, credentials: true });
  // Set TRUST_PROXY to the number of proxies in front of the API, or rate limits trust a forged X-Forwarded-For.
  if (config.trustProxy > 0) app.set('trust proxy', config.trustProxy);
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalInterceptors(new ResponseInterceptor(app.get(Reflector)));

  if (!config.isProd || process.env.SWAGGER_ENABLED === 'true') {
    const doc = new DocumentBuilder()
      .setTitle('ShuttleX Auction API')
      .setDescription('Badminton player auction (demo).')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, doc));
  }
}
