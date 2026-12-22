import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { env } from './config/env.js';
import { RedisIoAdapter } from './live/redis-io.adapter.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
  configureApp(app);
  const { redisUrl } = env();
  if (redisUrl) {
    const adapter = new RedisIoAdapter(app);
    await adapter.connect(redisUrl);
    app.useWebSocketAdapter(adapter);
  }
  app.enableShutdownHooks();
  await app.listen(env().port);
}
// Not awaited at the top level: hosts such as Vercel load this module and wait for it to
// finish before they let the server listen.
bootstrap().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
