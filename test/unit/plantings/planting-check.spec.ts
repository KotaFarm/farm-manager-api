import { describe, expect, it, vi } from 'vitest';
import {
  HARVEST_GAP_DAYS,
  NO_HARVEST_DAYS,
  STILL_GROWING_QUIET_DAYS,
  checkReason,
  daysBefore,
  daysBetween,
  isoDay,
  plantingNudges,
  type GrowingPlanting,
  type HarvestedCrop,
} from '../../../src/modules/plantings/planting-check.logic';
import { PlantingsService } from '../../../src/modules/plantings/plantings.service';
import { PlantingsRepository } from '../../../src/modules/plantings/plantings.repository';
import type { FarmContext } from '../../../src/common/auth/principal';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { mockPrisma } from '../../helpers/mocks';

const today = '2026-12-06';
const okra = { id: 5n, name: 'Okra', localName: 'भिंडी' };
const guava = { id: 9n, name: 'Guava', localName: null };
const beds = { id: 10n, name: 'Vegetable Beds' };

function growing(over: Partial<GrowingPlanting> = {}): GrowingPlanting {
  return { id: 1n, crop: okra, zone: beds, sowDate: '2026-09-28', lastHarvest: '2026-12-04', growingCheckedOn: null, treeCrop: false, ...over };
}
function harvested(over: Partial<HarvestedCrop> = {}): HarvestedCrop {
  return { crop: okra, lastHarvest: '2026-12-04', covered: false, treeCrop: false, ...over };
}

describe('dates', () => {
  it('counts whole days and steps back', () => {
    expect(daysBetween('2026-11-08', today)).toBe(28);
    expect(daysBefore(today, 30)).toBe('2026-11-06');
    expect(isoDay(new Date('2026-12-06T00:00:00Z'))).toBe('2026-12-06');
    expect(isoDay(null)).toBeNull();
  });
});

describe('checkReason', () => {
  it('stays quiet while pickings continue, asks once they stop', () => {
    expect(checkReason(growing(), today)).toBeNull();
    expect(checkReason(growing({ lastHarvest: daysBefore(today, HARVEST_GAP_DAYS - 1) }), today)).toBeNull();
    expect(checkReason(growing({ lastHarvest: daysBefore(today, HARVEST_GAP_DAYS) }), today)).toBe('HARVESTS_STOPPED');
  });

  it('asks about a never-harvested planting only once it is old', () => {
    expect(checkReason(growing({ lastHarvest: null, sowDate: daysBefore(today, NO_HARVEST_DAYS - 1) }), today)).toBeNull();
    expect(checkReason(growing({ lastHarvest: null, sowDate: daysBefore(today, NO_HARVEST_DAYS) }), today)).toBe('NO_HARVEST');
  });

  it('"Still growing" quiets it for a while; trees are never asked about', () => {
    const stopped = { lastHarvest: '2026-10-01' };
    expect(checkReason(growing({ ...stopped, growingCheckedOn: daysBefore(today, STILL_GROWING_QUIET_DAYS - 1) }), today)).toBeNull();
    expect(checkReason(growing({ ...stopped, growingCheckedOn: daysBefore(today, STILL_GROWING_QUIET_DAYS) }), today)).toBe('HARVESTS_STOPPED');
    expect(checkReason(growing({ ...stopped, treeCrop: true }), today)).toBeNull();
  });
});

describe('plantingNudges', () => {
  it('lists unlogged crops (latest first) and plantings to check (longest quiet first)', () => {
    const coriander = { id: 6n, name: 'Coriander', localName: null };
    const napier = { id: 7n, name: 'Napier', localName: null };
    const ridge = { id: 8n, name: 'Ridge Gourd', localName: null };
    const out = plantingNudges(
      [
        growing(),
        growing({ id: 2n, crop: coriander, zone: null, lastHarvest: '2026-11-07' }),
        growing({ id: 3n, crop: napier, lastHarvest: null, sowDate: '2026-05-01' }),
        growing({ id: 4n, crop: { ...coriander, name: 'Beans' }, lastHarvest: '2026-11-07' }),
      ],
      [
        harvested({ covered: true }),
        harvested({ crop: guava, treeCrop: true }),
        harvested({ crop: ridge, lastHarvest: '2026-11-20' }),
        harvested({ crop: { ...ridge, name: 'Cowpea' }, lastHarvest: '2026-10-11' }),
        harvested({ crop: { ...ridge, name: 'Peanuts' }, lastHarvest: '2026-11-20' }),
        harvested({ crop: { ...ridge, name: 'Palak' }, lastHarvest: '2026-12-04' }),
      ],
      today,
    );
    expect(out.unlogged.map((u) => u.crop.name)).toEqual(['Palak', 'Peanuts', 'Ridge Gourd']);
    expect(out.unlogged[0]).toEqual({ crop: { ...ridge, name: 'Palak' }, lastHarvest: '2026-12-04' });
    expect(out.check.map((c) => [c.crop.name, c.reason])).toEqual([
      ['Napier', 'NO_HARVEST'],
      ['Beans', 'HARVESTS_STOPPED'],
      ['Coriander', 'HARVESTS_STOPPED'],
    ]);
    expect(out.check[2]).toEqual({ id: 2n, crop: coriander, zone: null, sowDate: '2026-09-28', lastHarvest: '2026-11-07', reason: 'HARVESTS_STOPPED' });
  });
});

describe('PlantingsService.nudges', () => {
  const manager: FarmContext = { farmId: 'f1', role: 'manager', permissions: ['field:read', 'field:write'], principal: { kind: 'member', userId: 'u1' } };

  it('reads the signals since 30 days back on the farm day', async () => {
    const repo = { plantingSignals: vi.fn(async () => ({ growing: [growing({ lastHarvest: '2026-10-01' })], harvested: [harvested()] })) };
    const svc = new PlantingsService(repo as unknown as PlantingsRepository);
    // 6 Dec 20:00 UTC is 7 Dec in India.
    const out = await svc.nudges(manager, new Date('2026-12-06T20:00:00Z'));
    expect(repo.plantingSignals).toHaveBeenCalledWith('f1', '2026-11-07');
    expect(out?.unlogged).toHaveLength(1);
    expect(out?.check).toHaveLength(1);
    await svc.nudges(manager);
    expect(repo.plantingSignals).toHaveBeenCalledTimes(2);
  });

  it('is null for people who cannot fix plantings', async () => {
    const repo = { plantingSignals: vi.fn() };
    const svc = new PlantingsService(repo as unknown as PlantingsRepository);
    await expect(svc.nudges({ ...manager, role: 'viewer', permissions: ['field:read'] })).resolves.toBeNull();
    expect(repo.plantingSignals).not.toHaveBeenCalled();
  });
});

describe('PlantingsRepository.plantingSignals', () => {
  it('runs two farm-scoped queries and shapes the rows', async () => {
    const prisma = mockPrisma();
    (prisma as unknown as { $queryRaw: unknown }).$queryRaw = vi
      .fn()
      .mockResolvedValueOnce([
        { id: 1n, cropId: 5n, cropName: 'Okra', cropLocalName: 'भिंडी', zoneId: 10n, zoneName: 'Vegetable Beds', sowDate: '2026-09-28', growingCheckedOn: null, lastHarvest: '2026-12-04', treeCrop: false },
        { id: 2n, cropId: 5n, cropName: 'Okra', cropLocalName: 'भिंडी', zoneId: null, zoneName: null, sowDate: '2026-10-28', growingCheckedOn: '2026-12-01', lastHarvest: null, treeCrop: false },
      ])
      .mockResolvedValueOnce([{ cropId: 9n, cropName: 'Guava', cropLocalName: null, lastHarvest: '2026-12-06', covered: false, treeCrop: true }]);
    const repo = new PlantingsRepository(prisma as unknown as PrismaService);
    const out = await repo.plantingSignals('f1', '2026-11-06');
    expect(out.growing).toEqual([
      growing(),
      growing({ id: 2n, zone: null, sowDate: '2026-10-28', growingCheckedOn: '2026-12-01', lastHarvest: null }),
    ]);
    expect(out.harvested).toEqual([{ crop: guava, lastHarvest: '2026-12-06', covered: false, treeCrop: true }]);
    const calls = (prisma as unknown as { $queryRaw: { mock: { calls: unknown[][] } } }).$queryRaw.mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[0]).toContain('f1');
    expect(calls[1]).toContain('2026-11-06');
  });
});
