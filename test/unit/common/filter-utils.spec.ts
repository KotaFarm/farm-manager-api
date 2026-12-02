import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, Logger, NotFoundException } from '@nestjs/common';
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
  it('passes HTTP errors through with their status and body', () => {
    const res = reply();
    new AllExceptionsFilter().catch(new NotFoundException('nope'), httpContext({}, res) as never);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.send).toHaveBeenCalledWith({
      statusCode: 404,
      error: { statusCode: 404, message: 'nope', error: 'Not Found' },
    });
  });

  it('hides unexpected errors behind a 500 and logs them', async () => {
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const res = reply();
    await new AllExceptionsFilter().catch(new Error('db down'), httpContext({}, res) as never);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.send).toHaveBeenCalledWith({ statusCode: 500, error: 'Internal server error' });
    expect(log).toHaveBeenCalled();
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
