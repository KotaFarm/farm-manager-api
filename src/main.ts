import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { Logger, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { etagHook } from './common/http/etag';
import { securityHeadersHook } from './common/http/security-headers';
import { createRateLimitHook } from './common/http/rate-limit';
import { createPhotoBodyHook, createPhotoLinksHook } from './common/http/photo-links';
import { corsOrigin, isProduction } from './common/http/cors';
import { startErrorReporting } from './common/monitoring/errors';

// BigInt ids (login_events, harvests) aren't valid JSON by default.
// Serialize them as strings so responses don't crash.
(BigInt.prototype as unknown as { toJSON: () => string }).toJSON = function () {
  return this.toString();
};

async function bootstrap() {
  // Server errors go to Sentry when SENTRY_DSN is set.
  startErrorReporting();
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter(),
  );

  // Photos are private: answers carry signed /v1/photos links instead of
  // storage addresses (before the ETag, so it fingerprints what is sent), and
  // links sent back in a body are stored as the plain address again.
  app.getHttpAdapter().getInstance().addHook('onSend', createPhotoLinksHook());
  app.getHttpAdapter().getInstance().addHook('preHandler', createPhotoBodyHook());
  // Unchanged GET answers cost a tiny 304 instead of the whole body.
  app.getHttpAdapter().getInstance().addHook('onSend', etagHook);
  app.getHttpAdapter().getInstance().addHook('onSend', securityHeadersHook);
  // Slows down one device hammering the API (much lower on sign-in endpoints).
  app.getHttpAdapter().getInstance().addHook('onRequest', createRateLimitHook());
  app.setGlobalPrefix('v1');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableCors({
    origin: corsOrigin(),
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Farm-Id'],
    // Every call carries a token, so the browser asks "may I?" (an OPTIONS
    // preflight) before each one: a whole extra round trip on a weak phone
    // signal. Let it remember the answer for a day (Chrome caps it at 2 hours).
    maxAge: 86400,
  });

  const swagger = new DocumentBuilder()
    .setTitle('Farm Manager API')
    .setDescription('Authentication + business logic. The database is storage only.')
    .setVersion('0.1.0')
    .addBearerAuth()
    .build();
  // The endpoint list is for developers: hidden on the live API unless
  // API_DOCS=on (it is public in the repo anyway, but no need to serve it).
  if (!isProduction() || process.env.API_DOCS === 'on') {
    SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, swagger));
  }

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port, '0.0.0.0');
  new Logger('Bootstrap').log(`API on http://localhost:${port}  (docs at /docs)`);
}
bootstrap();
