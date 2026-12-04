import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { reportError } from '../monitoring/errors';
import { errorBody, requestIdOf } from '../http/api-error';

/**
 * Every error leaves in one shape (`src/common/http/api-error.ts`):
 * `{ statusCode, error: { code, message, details? }, requestId? }`.
 * Unexpected errors become a 500 that hides the cause and goes to Sentry.
 * Throw with a specific code via `coded(...)` from that file.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exception');

  async catch(exception: unknown, host: ArgumentsHost): Promise<void> {
    const http = host.switchToHttp();
    const res = http.getResponse<FastifyReply>();
    const req = http.getRequest<{ id?: unknown; headers?: Record<string, unknown> }>();
    const known = exception instanceof HttpException;
    const status = known ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;

    if (status >= 500) {
      this.logger.error(exception);
      await reportError(exception);
    }
    // Only messages we wrote (HttpException) are shown; a crash's never is.
    const response = known ? exception.getResponse() : undefined;
    res.status(status).send(errorBody(status, response, requestIdOf(req)));
  }
}
