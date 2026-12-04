import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { PublicModule } from '../../modules/public/public.module';
import { ApiErrorDto } from './api-error.dto';

/** The app API's OpenAPI document (/docs, local only). */
export function appDocument(app: INestApplication) {
  const config = new DocumentBuilder()
    .setTitle('Farm Manager API')
    .setDescription(
      'Authentication + business logic. The database is storage only. ' +
        'Every error answers `ApiErrorDto`: branch on `error.code`, show `error.message`.',
    )
    .setVersion('1.0.0')
    .addBearerAuth()
    .build();
  return SwaggerModule.createDocument(app, config, { extraModels: [ApiErrorDto] });
}

/**
 * The public API's own document (/v1/public/docs, JSON at -json): only the
 * /v1/public endpoints. Outside sites build on it, so CI compares it with
 * the committed `docs/public-openapi.json` (scripts/ci/public-spec.mjs).
 */
export function publicDocument(app: INestApplication) {
  const config = new DocumentBuilder()
    .setTitle('Kovana public API')
    .setDescription(
      'Read-only farm data for websites and partners. No sign-in; any website may call it. ' +
        'Answers are cached for 5 minutes. Photo links expire after about a week: fetch again rather than storing them. ' +
        'Lists page with `nextCursor`. Errors answer `ApiErrorDto`: branch on `error.code`. ' +
        'Fields are only ever added, never renamed or removed.',
    )
    .setVersion('1.1.0')
    .build();
  return SwaggerModule.createDocument(app, config, { include: [PublicModule], extraModels: [ApiErrorDto] });
}
