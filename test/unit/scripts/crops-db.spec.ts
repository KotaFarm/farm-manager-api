import { describe, expect, it } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { cropResolver } from '../../../scripts/import/crops-db';
import { mockPrisma } from '../../helpers/mocks';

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
