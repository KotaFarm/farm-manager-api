import { describe, expect, it, vi } from 'vitest';
import { BadGatewayException, BadRequestException, ForbiddenException, Logger, NotFoundException } from '@nestjs/common';
import { coded, codedStatus, defaultCode, errorBody, requestIdOf } from '../../../src/common/http/api-error';
import { plainToInstance } from 'class-transformer';
import { AllExceptionsFilter } from '../../../src/common/filters/all-exceptions.filter';
import { isUniqueViolation } from '../../../src/common/utils/prisma-errors';
import { IdParamPipe } from '../../../src/common/utils/id-param.pipe';
import { IdString } from '../../../src/common/utils/id.dto';
import { WORKER_ROLE } from '../../../src/common/auth/principal';
import { httpContext } from '../../helpers/mocks';

function reply() {
  const res = { status: vi.fn(), send: vi.fn() };
  res.status.mockReturnValue(res);
  return res;
}

describe('AllExceptionsFilter', () => {
  it('sends HTTP errors in the one shape, with a default code and the request id', async () => {
    const res = reply();
    await new AllExceptionsFilter().catch(
      new NotFoundException('nope'),
      httpContext({ headers: { 'x-vercel-id': 'bom1::abc' } }, res) as never,
    );
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.send).toHaveBeenCalledWith({
      statusCode: 404,
      error: { code: 'NOT_FOUND', message: 'nope' },
      requestId: 'bom1::abc',
    });
  });

  it('keeps a specific code', async () => {
    const res = reply();
    await new AllExceptionsFilter().catch(coded(ForbiddenException, 'ROLE_CANT', 'No'), httpContext({ id: 'req-1' }, res) as never);
    expect(res.send).toHaveBeenCalledWith({ statusCode: 403, error: { code: 'ROLE_CANT', message: 'No' }, requestId: 'req-1' });
  });

  it('turns validation lists into one message plus details', async () => {
    const res = reply();
    await new AllExceptionsFilter().catch(new BadRequestException(['a is bad', 'b is bad']), httpContext({}, res) as never);
    expect(res.send).toHaveBeenCalledWith({
      statusCode: 400,
      error: { code: 'VALIDATION', message: 'a is bad, b is bad', details: ['a is bad', 'b is bad'] },
    });
  });

  it('hides unexpected errors behind a 500 and logs them', async () => {
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const res = reply();
    await new AllExceptionsFilter().catch(new Error('db down'), httpContext({}, res) as never);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.send).toHaveBeenCalledWith({ statusCode: 500, error: { code: 'INTERNAL', message: 'Internal server error' } });
    expect(log).toHaveBeenCalled();
  });

  it('keeps the wording of a 5xx we threw on purpose', async () => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const res = reply();
    await new AllExceptionsFilter().catch(new BadGatewayException('Try again.'), httpContext({}, res) as never);
    expect(res.send).toHaveBeenCalledWith({ statusCode: 502, error: { code: 'INTERNAL', message: 'Try again.' } });
  });
});

describe('errorBody', () => {
  it('gives every status a default code', () => {
    const codes = [400, 401, 403, 404, 409, 412, 413, 426, 429, 418, 503].map((s) => defaultCode(s));
    expect(codes).toEqual([
      'BAD_REQUEST', 'UNAUTHORIZED', 'FORBIDDEN', 'NOT_FOUND', 'CONFLICT', 'PRECONDITION_FAILED',
      'TOO_LARGE', 'UPGRADE_REQUIRED', 'RATE_LIMITED', 'ERROR', 'INTERNAL',
    ]);
  });

  it('copes with bodies that carry no message', () => {
    expect(errorBody(400, {})).toEqual({ statusCode: 400, error: { code: 'BAD_REQUEST', message: 'Something went wrong' } });
    expect(errorBody(400, undefined).error.message).toBe('Something went wrong');
    expect(errorBody(429, codedStatus(429, 'PIN_LOCKED', 'Wait').getResponse())).toEqual({
      statusCode: 429,
      error: { code: 'PIN_LOCKED', message: 'Wait' },
    });
  });

  it('finds the request id from Vercel, else Fastify', () => {
    expect(requestIdOf({ headers: { 'x-vercel-id': 'v1' }, id: 'f1' })).toBe('v1');
    expect(requestIdOf({ headers: {}, id: 'f1' })).toBe('f1');
    expect(requestIdOf({ id: 7 })).toBeUndefined();
    expect(requestIdOf(undefined)).toBeUndefined();
  });
});

describe('small utilities', () => {
  it('isUniqueViolation spots Prisma P2002 only', () => {
    expect(isUniqueViolation({ code: 'P2002' })).toBe(true);
    expect(isUniqueViolation({ code: 'P2025' })).toBe(false);
    expect(isUniqueViolation(new Error('x'))).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
  });

  it('IdParamPipe accepts digit ids only', () => {
    const pipe = new IdParamPipe();
    expect(pipe.transform('42')).toBe('42');
    expect(() => pipe.transform('4x')).toThrow(BadRequestException);
  });

  it('IdString turns numbers into strings and leaves the rest alone', () => {
    class Dto {
      @IdString()
      id?: unknown;
    }
    expect(plainToInstance(Dto, { id: 7 }).id).toBe('7');
    expect(plainToInstance(Dto, { id: '8' }).id).toBe('8');
  });

  it('exports the worker role name', () => {
    expect(WORKER_ROLE).toBe('worker');
  });
});
