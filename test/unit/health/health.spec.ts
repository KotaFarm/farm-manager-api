import { describe, expect, it, vi } from 'vitest';
import { ServiceUnavailableException } from '@nestjs/common';
import { HealthController } from '../../../src/modules/health/health.controller';
import { HealthService } from '../../../src/modules/health/health.service';
import { HealthRepository } from '../../../src/modules/health/health.repository';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { mockPrisma } from '../../helpers/mocks';

describe('HealthRepository', () => {
  it('pings the database with a trivial query', async () => {
    const prisma = mockPrisma();
    await new HealthRepository(prisma as unknown as PrismaService).ping();
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
  });
});

describe('HealthService', () => {
  it('is ready when the database answers', async () => {
    const svc = new HealthService({ ping: vi.fn(async () => undefined) } as unknown as HealthRepository);
    expect(await svc.ready()).toEqual({ status: 'ok', database: 'ok', ts: expect.any(String) });
  });

  it('returns 503 (not 500) when the database is unreachable', async () => {
    const svc = new HealthService({
      ping: vi.fn(async () => {
        throw new Error('connection refused');
      }),
    } as unknown as HealthRepository);
    const err = await svc.ready().catch((e) => e);
    expect(err).toBeInstanceOf(ServiceUnavailableException);
    expect(err.getResponse()).toEqual({ status: 'error', database: 'unreachable' });
  });
});

describe('HealthController', () => {
  const ready = vi.fn(async () => ({ status: 'ok' }));
  const controller = new HealthController({ ready } as unknown as HealthService);

  it('reports liveness without touching the database', () => {
    expect(controller.check()).toEqual({ status: 'ok', ts: expect.any(String) });
    expect(ready).not.toHaveBeenCalled();
  });

  it('delegates readiness to the service', async () => {
    expect(await controller.ready()).toEqual({ status: 'ok' });
  });
});
