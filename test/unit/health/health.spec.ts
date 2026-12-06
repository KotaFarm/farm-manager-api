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
  it('is ready when the database answers, and says Drive copy is off without its settings', async () => {
    vi.stubEnv('DRIVE_COPY_URL', '');
    vi.stubEnv('FIREBASE_PROJECT_ID', '');
    const svc = new HealthService({ ping: vi.fn(async () => undefined) } as unknown as HealthRepository);
    expect(await svc.ready()).toEqual({ status: 'ok', database: 'ok', driveCopy: 'off', sms: 'off', ts: expect.any(String) });
    vi.unstubAllEnvs();
  });

  it('says Drive copy is on when both settings are there (never their values)', async () => {
    vi.stubEnv('DRIVE_COPY_URL', 'https://script.google.com/macros/s/x/exec');
    vi.stubEnv('DRIVE_COPY_SECRET', 'secret');
    const svc = new HealthService({ ping: vi.fn(async () => undefined) } as unknown as HealthRepository);
    const body = await svc.ready();
    expect(body.driveCopy).toBe('on');
    expect(JSON.stringify(body)).not.toContain('secret');
    vi.unstubAllEnvs();
  });

  it('says SMS codes are on when the Firebase project is set', async () => {
    vi.stubEnv('FIREBASE_PROJECT_ID', 'kovana-farm');
    const svc = new HealthService({ ping: vi.fn(async () => undefined) } as unknown as HealthRepository);
    const body = await svc.ready();
    expect(body.sms).toBe('on');
    vi.unstubAllEnvs();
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
