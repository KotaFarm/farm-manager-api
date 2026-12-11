import { describe, expect, it, vi } from 'vitest';
import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DriveCopyService, NOT_THIS_FARM_MESSAGE } from '../../../src/modules/uploads/drive-copy.service';
import { DriveCopyRepository } from '../../../src/modules/uploads/drive-copy.repository';
import { DriveOriginalDto, UploadsController } from '../../../src/modules/uploads/uploads.controller';
import type { UploadsService } from '../../../src/modules/uploads/uploads.service';
import { PERMISSIONS_KEY } from '../../../src/common/decorators/can.decorator';
import type { FarmContext } from '../../../src/common/auth/principal';
import { check } from '../../helpers/validate';
import { mockPrisma } from '../../helpers/mocks';
import {
  DRIVE_TICKET_SECONDS,
  appPhotoPath,
  driveCopyConfig,
  driveCopyFarms,
  driveName,
  driveStem,
  driveTicketSignature,
  stemOf,
} from '../../../src/common/utils/drive-copy';

const URL_OF = (p: string) => `https://x.supabase.co/storage/v1/object/public/farm-photos/${p}`;
const NOW = Date.UTC(2026, 11, 5, 12);
const seen = { takenAt: new Date('2026-12-03T20:00:00Z'), createdAt: new Date('2026-12-05T01:00:00Z') };

function setUp() {
  vi.stubEnv('DRIVE_COPY_URL', 'https://script.google.com/macros/s/abc/exec');
  vi.stubEnv('DRIVE_COPY_SECRET', 's3cret');
  delete process.env.SUPABASE_STORAGE_BUCKET;
}

function service(rows: [unknown, unknown, unknown], farm: { slug: string } | null = { slug: 'kovana' }) {
  const repo = { findPhoto: vi.fn(async () => rows), farmSlug: vi.fn(async () => farm) };
  return { svc: new DriveCopyService(repo as unknown as DriveCopyRepository), repo };
}

describe('drive-copy helpers', () => {
  it('reads our photo paths and leaves out AppSheet imports and other sites', () => {
    expect(appPhotoPath(URL_OF('farm/activities/2026-12/abc%20d.jpg'), 'farm-photos')).toBe('farm/activities/2026-12/abc d.jpg');
    expect(appPhotoPath(URL_OF('farm/activities/appsheet/a-1.jpg'), 'farm-photos')).toBeNull();
    expect(appPhotoPath('https://drive.google.com/file/d/1/view', 'farm-photos')).toBeNull();
  });

  it('names a photo by its India date and the start of its id', () => {
    const stem = driveStem('farm/activities/2026-12/544263d7-b2d7.JPG', new Date('2026-12-03T20:00:00Z'));
    expect(stem).toBe('Kovana app 2026-12-04 544263d7');
    expect(driveName(stem, 'HEIC')).toBe('Kovana app 2026-12-04 544263d7.heic');
    expect(driveName(stem, undefined)).toBe('Kovana app 2026-12-04 544263d7.jpg');
    expect(driveStem('farm/x/abc', new Date('2026-12-01T00:00:00Z'))).toBe('Kovana app 2026-12-01 abc');
    expect(stemOf('Kovana app 2026-12-04 544263d7.heic')).toBe('Kovana app 2026-12-04 544263d7');
  });

  it('is set up only with both the address and the secret', () => {
    vi.stubEnv('DRIVE_COPY_URL', 'https://a');
    vi.stubEnv('DRIVE_COPY_SECRET', ' ');
    expect(driveCopyConfig()).toBeNull();
    vi.stubEnv('DRIVE_COPY_SECRET', 'k');
    expect(driveCopyConfig()).toEqual({ url: 'https://a', secret: 'k' });
    delete process.env.DRIVE_COPY_URL;
    expect(driveCopyConfig()).toBeNull();
  });
});

describe('DriveCopyService.ticket', () => {
  it('gives a signed ticket for a work photo, named like the nightly copy, with the original type', async () => {
    setUp();
    const { svc, repo } = service([seen, null, null]);
    const t = await svc.ticket('f1', URL_OF('f1/activities/2026-12/544263d7-b2d7.jpg'), 'image/heic', NOW);
    expect(repo.findPhoto).toHaveBeenCalledWith('f1', URL_OF('f1/activities/2026-12/544263d7-b2d7.jpg'));
    const expires = NOW / 1000 + DRIVE_TICKET_SECONDS;
    expect(t).toEqual({
      uploadUrl: 'https://script.google.com/macros/s/abc/exec',
      folder: 'Daily Work_Images',
      name: 'Kovana app 2026-12-04 544263d7.heic',
      expires,
      signature: driveTicketSignature('s3cret', 'Daily Work_Images', 'Kovana app 2026-12-04 544263d7.heic', expires),
    });
    expect(t.signature).toMatch(/^[0-9a-f]{64}$/);
  });

  it('picks the folder by the entry the photo is on, dated by saving when the taking time is unknown', async () => {
    setUp();
    const url = URL_OF('f1/activities/2026-12/aaaa.jpg');
    const noDate = { takenAt: null, createdAt: seen.createdAt };
    expect((await service([null, noDate, null]).svc.ticket('f1', url, 'image/jpeg', NOW)).folder).toBe('Harvest_Images');
    expect((await service([null, null, { ...noDate, treeCheckId: 5n, taskId: null }]).svc.ticket('f1', url, 'image/jpeg', NOW)).folder).toBe('Progress_Images');
    expect((await service([null, null, { ...noDate, treeCheckId: null, taskId: 4n }]).svc.ticket('f1', url, 'image/jpeg', NOW)).folder).toBe('Daily Work_Images');
    const planting = await service([null, null, { ...noDate, treeCheckId: null, taskId: null }]).svc.ticket('f1', url, 'image/jpeg', NOW);
    expect(planting).toMatchObject({ folder: 'Plantings_Images', name: 'Kovana app 2026-12-05 aaaa.jpg' });
  });

  it('refuses when Drive copies are not set up', async () => {
    delete process.env.DRIVE_COPY_URL;
    await expect(service([seen, null, null]).svc.ticket('f1', URL_OF('f1/a.jpg'), 'image/jpeg')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('refuses photos not in this farm, AppSheet imports and other sites', async () => {
    setUp();
    await expect(service([null, null, null]).svc.ticket('f1', URL_OF('f1/a.jpg'), 'image/jpeg')).rejects.toBeInstanceOf(NotFoundException);
    const { svc, repo } = service([seen, null, null]);
    await expect(svc.ticket('f1', URL_OF('f1/activities/appsheet/a.jpg'), 'image/jpeg')).rejects.toBeInstanceOf(NotFoundException);
    await expect(svc.ticket('f1', 'https://evil.example/a.jpg', 'image/jpeg')).rejects.toBeInstanceOf(NotFoundException);
    expect(repo.findPhoto).not.toHaveBeenCalled();
    // A bill of an expense never goes to the farm's photo folders.
    const bill = { takenAt: null, createdAt: seen.createdAt, treeCheckId: null, taskId: null, expenseId: 3n };
    await expect(service([null, null, bill]).svc.ticket('f1', URL_OF('f1/activities/2026-12/b.jpg'), 'image/jpeg')).rejects.toBeInstanceOf(NotFoundException);
  });

  it("gives tickets only to the farms whose Drive it is (DRIVE_COPY_FARMS, default kovana)", async () => {
    setUp();
    const url = URL_OF('f1/activities/2026-12/a.jpg');
    // The reviewers' demo farm, a missing farm: 404, so phones drop the original instead of retrying.
    await expect(service([seen, null, null], { slug: 'demo' }).svc.ticket('f1', url, 'image/jpeg')).rejects.toThrow(NOT_THIS_FARM_MESSAGE);
    await expect(service([seen, null, null], null).svc.ticket('f1', url, 'image/jpeg')).rejects.toBeInstanceOf(NotFoundException);
    vi.stubEnv('DRIVE_COPY_FARMS', ' other , demo ');
    expect(driveCopyFarms()).toEqual(['other', 'demo']);
    expect((await service([seen, null, null], { slug: 'demo' }).svc.ticket('f1', url, 'image/jpeg')).folder).toBe('Daily Work_Images');
    vi.stubEnv('DRIVE_COPY_FARMS', '');
    expect(driveCopyFarms()).toEqual(['kovana']);
  });
});

describe('DriveCopyRepository', () => {
  it('looks in all three photo tables, only in the farm', async () => {
    const prisma = mockPrisma();
    await new DriveCopyRepository(prisma as never).findPhoto('f1', 'u');
    expect(prisma.activityPhoto.findFirst.mock.calls[0][0].where).toEqual({ url: 'u', activity: { farmId: 'f1' } });
    expect(prisma.harvestPhoto.findFirst.mock.calls[0][0].where).toEqual({ url: 'u', harvest: { farmId: 'f1' } });
    expect(prisma.photo.findFirst.mock.calls[0][0].where).toEqual({ url: 'u', farmId: 'f1' });
    await new DriveCopyRepository(prisma as never).farmSlug('f1');
    expect(prisma.farm.findUnique).toHaveBeenCalledWith({ where: { id: 'f1' }, select: { slug: true } });
  });
});

describe('POST /v1/uploads/drive-original', () => {
  it('is for people who can add field entries, in the caller farm', async () => {
    expect(new Reflector().get(PERMISSIONS_KEY, UploadsController.prototype.driveOriginal)).toEqual(['field:write']);
    const drive = { ticket: vi.fn(async () => 'ticket') };
    const ctl = new UploadsController({} as UploadsService, drive as unknown as DriveCopyService);
    expect(await ctl.driveOriginal({ farmId: 'f1' } as FarmContext, { url: 'u', contentType: 'image/heic' })).toBe('ticket');
    expect(drive.ticket).toHaveBeenCalledWith('f1', 'u', 'image/heic');
  });

  it('takes a photo address and an image type', async () => {
    expect((await check(DriveOriginalDto, { url: URL_OF('f/a.jpg'), contentType: 'image/jpeg' })).errors).toHaveLength(0);
    expect((await check(DriveOriginalDto, { url: 5, contentType: 'text/plain' })).properties.sort()).toEqual(['contentType', 'url']);
  });
});
