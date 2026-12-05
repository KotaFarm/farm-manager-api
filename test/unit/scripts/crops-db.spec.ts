import { describe, expect, it } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { cropResolver, fillCropDetails } from '../../../scripts/import/crops-db';
import { mockPrisma } from '../../helpers/mocks';
import type { Row } from '../../../scripts/import/appsheet';

describe('AppSheet crop resolver', () => {
  it('matches by name or alias and creates missing crops with their bracket alias', async () => {
    const prisma = mockPrisma();
    prisma.crop.findMany.mockResolvedValue([{ id: 1n, name: 'Cucumber', aliases: [{ alias: 'Kheera' }] }]);
    prisma.crop.create.mockResolvedValueOnce({ id: 50n }).mockResolvedValueOnce({ id: 51n });
    const r = await cropResolver(prisma as unknown as PrismaClient, 'f1', false);
    expect(await r.resolve('Cucumber (Kheera)')).toBe(1n);
    expect(await r.resolve('Ridge Gourd (Tori)')).toBe(50n);
    expect(prisma.crop.create).toHaveBeenCalledWith({ data: { farmId: 'f1', name: 'Ridge Gourd', aliases: { create: { alias: 'Tori' } } } });
    expect(await r.resolve('Tori')).toBe(50n); // found again by its alias, not created twice
    expect(await r.resolve('Neem')).toBe(51n);
    expect(prisma.crop.create).toHaveBeenLastCalledWith({ data: { farmId: 'f1', name: 'Neem', aliases: undefined } });
    expect(r.created).toEqual(['Ridge Gourd', 'Neem']);
  });

  it('writes nothing in a dry run', async () => {
    const prisma = mockPrisma();
    prisma.crop.findMany.mockResolvedValue([]);
    const r = await cropResolver(prisma as unknown as PrismaClient, 'f1', true);
    expect(await r.resolve('Neem')).toBe(-1n);
    expect(await r.resolve('Karanj')).toBe(-2n);
    expect(await r.resolve('neem')).toBe(-1n);
    expect(prisma.crop.create).not.toHaveBeenCalled();
  });
});

describe('AppSheet crop details', () => {
  it('fills only empty description and shelf life, from matching rows', async () => {
    const prisma = mockPrisma();
    prisma.crop.findMany.mockResolvedValue([
      { id: 1n, name: 'Okra', description: null, shelfLifeDays: null, aliases: [{ alias: 'Bhindi' }] },
      { id: 2n, name: 'Palak', description: 'Owner wrote this', shelfLifeDays: 2, aliases: [] },
      { id: 3n, name: 'Garlic', description: null, shelfLifeDays: null, aliases: [] },
    ]);
    const rows: Row[] = [
      { ID: '1', Crop: 'Bhindi', Description: 'Tender green pods', 'Shelf Life (days)': '4' },
      { ID: '2', Crop: 'Palak', Description: 'Leafy greens', 'Shelf Life (days)': 3 },
      { ID: '3', Crop: 'Garlic', Description: '', 'Shelf Life (days)': 'n/a' },
      { ID: '4', Crop: 'Unknown', Description: 'x' },
    ];
    expect(await fillCropDetails(prisma as unknown as PrismaClient, 'f1', rows, true)).toBe(1);
    expect(prisma.crop.update).not.toHaveBeenCalled();
    expect(await fillCropDetails(prisma as unknown as PrismaClient, 'f1', rows, false)).toBe(1);
    expect(prisma.crop.update).toHaveBeenCalledTimes(1);
    expect(prisma.crop.update).toHaveBeenCalledWith({ where: { id: 1n }, data: { description: 'Tender green pods', shelfLifeDays: 4 } });
  });

  it('works when the tab has no shelf life column', async () => {
    const prisma = mockPrisma();
    prisma.crop.findMany.mockResolvedValue([{ id: 1n, name: 'Okra', description: null, shelfLifeDays: null, aliases: [] }]);
    await fillCropDetails(prisma as unknown as PrismaClient, 'f1', [{ Crop: 'Okra', Description: 'Pods' }], false);
    expect(prisma.crop.update).toHaveBeenCalledWith({ where: { id: 1n }, data: { description: 'Pods', shelfLifeDays: undefined } });
  });
});
