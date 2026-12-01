import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { Logger, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { etagHook } from './common/http/etag';
import { securityHeadersHook } from './common/http/security-headers';

// BigInt ids (login_events, harvests) aren't valid JSON by default.
// Serialize them as strings so responses don't crash.
(BigInt.prototype as unknown as { toJSON: () => string }).toJSON = function () {
  return this.toString();
};

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter(),
  );

  // Unchanged GET answers cost a tiny 304 instead of the whole body.
  app.getHttpAdapter().getInstance().addHook('onSend', etagHook);
  app.getHttpAdapter().getInstance().addHook('onSend', securityHeadersHook);
  app.setGlobalPrefix('v1');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableCors({
    origin: process.env.CORS_ORIGIN?.split(',').map((s) => s.trim()) ?? true,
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
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, swagger));

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port, '0.0.0.0');
  new Logger('Bootstrap').log(`API on http://localhost:${port}  (docs at /docs)`);
}
bootstrap();
