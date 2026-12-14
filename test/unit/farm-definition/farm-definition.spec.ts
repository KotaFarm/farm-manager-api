import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { FarmDefinitionService } from '../../../src/modules/farm-definition/farm-definition.service';
import { FarmDefinitionRepository } from '../../../src/modules/farm-definition/farm-definition.repository';
import { FarmAssetsController, FarmDocumentsController, ZonePlantsController } from '../../../src/modules/farm-definition/farm-definition.controllers';
import {
  CreateAssetDto,
  CreateDocumentDto,
  DocumentUploadDto,
  UpdateAssetDto,
  UpdateDocumentDto,
  ZonePlantsQueryDto,
} from '../../../src/modules/farm-definition/dto/farm-definition.dto';
import { ASSET_KINDS, DOCUMENT_KINDS, PLANT_GROWTH, PLANT_LAYERS, WATER_SOURCES } from '../../../src/modules/farm-definition/kinds';
import type { UploadsService } from '../../../src/modules/uploads/uploads.service';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import type { FarmContext } from '../../../src/common/auth/principal';
import { MEMBERS_ONLY_KEY, PERMISSIONS_KEY } from '../../../src/common/decorators/can.decorator';
import { mockPrisma, type PrismaMock } from '../../helpers/mocks';
import { check } from '../../helpers/validate';

const unique = Object.assign(new Error('dup'), { code: 'P2002' });
const DOCS = 'https://proj.supabase.co/storage/v1/object/public/farm-photos/f1/documents/';

function repoMock() {
  return {
    listAssets: vi.fn(async () => []),
    findAsset: vi.fn(async (_f: string, id: bigint): Promise<unknown> => ({ id })),
    createAsset: vi.fn(async () => ({ id: 7n })),
    updateAsset: vi.fn(async () => ({ id: 7n })),
    findZone: vi.fn(async (_f: string, id: bigint): Promise<unknown> => ({ id })),
    listDocuments: vi.fn(async () => []),
    findDocument: vi.fn(async (): Promise<unknown> => ({ id: 9n, url: `${DOCS}a.pdf` })),
    createDocument: vi.fn(async () => ({ id: 9n })),
    updateDocument: vi.fn(async () => ({ id: 9n })),
    deleteDocument: vi.fn(async () => ({ id: 9n })),
    listPlants: vi.fn(async () => []),
  };
}

describe('FarmDefinitionService: infrastructure', () => {
  let repo: ReturnType<typeof repoMock>;
  let svc: FarmDefinitionService;
  const uploads = { removeFile: vi.fn(async () => true) };
  beforeEach(() => {
    repo = repoMock();
    svc = new FarmDefinitionService(repo as unknown as FarmDefinitionRepository, uploads as unknown as UploadsService);
  });

  it('lists kinds with labels, and items (hidden ones on request)', async () => {
    expect(svc.kinds()).toEqual({ assets: ASSET_KINDS, waterSources: WATER_SOURCES, documents: DOCUMENT_KINDS, plantLayers: PLANT_LAYERS, plantGrowth: PLANT_GROWTH });
    await svc.listAssets('f1');
    expect(repo.listAssets).toHaveBeenLastCalledWith('f1', false);
    await svc.listAssets('f1', true);
    expect(repo.listAssets).toHaveBeenLastCalledWith('f1', true);
  });

  it('adds an item, checking its zone and water source belong to the farm', async () => {
    await svc.createAsset('f1', {
      kind: 'drip', name: ' Drip line A ', zoneId: '3', sourceId: '5', details: ' 2 km ', working: true, installedOn: '2024-03-01',
    });
    expect(repo.findZone).toHaveBeenCalledWith('f1', 3n);
    expect(repo.findAsset).toHaveBeenCalledWith('f1', 5n);
    expect(repo.createAsset).toHaveBeenCalledWith('f1', {
      kind: 'drip', name: 'Drip line A', zoneId: 3n, sourceId: 5n, details: '2 km', working: true,
      installedOn: new Date('2024-03-01'), sortOrder: undefined,
    });
    await svc.createAsset('f1', { kind: 'tubewell', name: 'Tubewell 1', details: ' ' });
    expect(repo.createAsset).toHaveBeenLastCalledWith('f1', expect.objectContaining({ zoneId: undefined, sourceId: undefined, details: undefined, installedOn: undefined }));
    repo.findZone.mockResolvedValueOnce(null);
    await expect(svc.createAsset('f1', { kind: 'pond', name: 'P', zoneId: '8' })).rejects.toThrow('Unknown zone for this farm');
    repo.findAsset.mockResolvedValueOnce(null);
    await expect(svc.createAsset('f1', { kind: 'drip', name: 'D', sourceId: '8' })).rejects.toThrow('Unknown source for this farm');
  });

  it('turns a duplicate name into 409 and passes other errors on', async () => {
    repo.createAsset.mockRejectedValueOnce(unique);
    await expect(svc.createAsset('f1', { kind: 'pond', name: 'P' })).rejects.toBeInstanceOf(ConflictException);
    repo.createAsset.mockRejectedValueOnce(new Error('db'));
    await expect(svc.createAsset('f1', { kind: 'pond', name: 'P' })).rejects.toThrow('db');
  });

  it('changes only what was sent; null clears; never feeds itself', async () => {
    await svc.updateAsset('f1', '7', { zoneId: null, sourceId: null, details: null, installedOn: null, working: false });
    expect(repo.updateAsset).toHaveBeenLastCalledWith(7n, {
      kind: undefined, name: undefined, zoneId: null, sourceId: null, details: null, working: false,
      installedOn: null, active: undefined, sortOrder: undefined,
    });
    await svc.updateAsset('f1', '7', { name: ' Tank ', active: false, installedOn: '2025-01-02' });
    expect(repo.updateAsset).toHaveBeenLastCalledWith(7n, expect.objectContaining({ name: 'Tank', active: false, installedOn: new Date('2025-01-02') }));
    await expect(svc.updateAsset('f1', '7', { sourceId: '7' })).rejects.toThrow("An item can't feed itself");
    repo.findAsset.mockResolvedValueOnce(null);
    await expect(svc.updateAsset('f1', '7', {})).rejects.toBeInstanceOf(NotFoundException);
    repo.updateAsset.mockRejectedValueOnce(unique);
    await expect(svc.updateAsset('f1', '7', { name: 'X' })).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('FarmDefinitionService: documents', () => {
  let repo: ReturnType<typeof repoMock>;
  let svc: FarmDefinitionService;
  let uploads: { removeFile: ReturnType<typeof vi.fn> };
  beforeEach(() => {
    vi.stubEnv('SUPABASE_URL', 'https://proj.supabase.co');
    delete process.env.SUPABASE_STORAGE_BUCKET;
    repo = repoMock();
    uploads = { removeFile: vi.fn(async () => true) };
    svc = new FarmDefinitionService(repo as unknown as FarmDefinitionRepository, uploads as unknown as UploadsService);
  });

  it('lists documents newest first by the date on the paper, else the day added', async () => {
    const at = (s: string) => new Date(s);
    repo.listDocuments.mockResolvedValueOnce([
      { id: 1n, datedOn: null, createdAt: at('2026-12-06T05:00:00Z') },
      { id: 5n, datedOn: at('2026-10-19'), createdAt: at('2026-12-09T14:00:00Z') },
      { id: 7n, datedOn: null, createdAt: at('2026-12-14T20:46:00Z') },
      { id: 6n, datedOn: at('2026-10-19'), createdAt: at('2026-12-09T14:00:00Z') },
      { id: 4n, datedOn: at('2026-10-19'), createdAt: at('2026-12-09T14:00:00Z') },
    ] as never);
    const list = (await svc.listDocuments('f1')) as unknown as { id: bigint; date: Date }[];
    expect(repo.listDocuments).toHaveBeenCalledWith('f1');
    expect(list.map((d) => d.id)).toEqual([7n, 1n, 6n, 5n, 4n]);
    expect(list[2].date).toEqual(at('2026-10-19'));
    expect(list[0].date).toEqual(at('2026-12-14T20:46:00Z'));
  });

  it('adds a document only from our storage, in this farm documents folder', async () => {
    await svc.createDocument('f1', 'u1', {
      title: ' Khasra ', kind: 'land_record', url: `${DOCS}a.pdf`, contentType: 'application/pdf',
      expiresOn: '2027-03-31', datedOn: '2026-10-19', zoneId: '3', assetId: '5', notes: ' copy ',
    });
    expect(repo.createDocument).toHaveBeenCalledWith('f1', {
      title: 'Khasra', kind: 'land_record', url: `${DOCS}a.pdf`, contentType: 'application/pdf',
      expiresOn: new Date('2027-03-31'), datedOn: new Date('2026-10-19'), zoneId: 3n, assetId: 5n, notes: 'copy', createdById: 'u1',
    });
    await svc.createDocument('f1', undefined, { title: 'T', kind: 'other', url: `${DOCS}b.jpg`, contentType: 'image/jpeg' });
    expect(repo.createDocument).toHaveBeenLastCalledWith('f1', expect.objectContaining({ expiresOn: undefined, datedOn: undefined, zoneId: undefined, assetId: undefined, notes: undefined }));
    const bad = [
      'https://evil.example/f1/documents/a.pdf',
      'https://proj.supabase.co/storage/v1/object/public/farm-photos/f1/activities/a.jpg',
      'https://proj.supabase.co/storage/v1/object/public/farm-photos/f2/documents/a.pdf',
      `${DOCS}../../f2/x.pdf`,
      `${DOCS}a.pdf?x=1`,
    ];
    for (const url of bad) {
      await expect(svc.createDocument('f1', 'u1', { title: 'T', kind: 'other', url, contentType: 'application/pdf' })).rejects.toThrow('Documents must be uploaded through the app');
    }
    vi.stubEnv('SUPABASE_URL', '');
    await expect(svc.createDocument('f1', 'u1', { title: 'T', kind: 'other', url: `${DOCS}a.pdf`, contentType: 'application/pdf' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('checks the zone and item a document is about', async () => {
    repo.findAsset.mockResolvedValueOnce(null);
    await expect(
      svc.createDocument('f1', 'u1', { title: 'T', kind: 'other', url: `${DOCS}a.pdf`, contentType: 'application/pdf', assetId: '4' }),
    ).rejects.toThrow('Unknown item for this farm');
  });

  it('edits a document; null clears', async () => {
    await svc.updateDocument('f1', '9', { title: ' Lease 2026 ', expiresOn: null, datedOn: '2026-12-01', zoneId: null, assetId: '5', notes: '' });
    expect(repo.updateDocument).toHaveBeenCalledWith(9n, {
      title: 'Lease 2026', kind: undefined, expiresOn: null, datedOn: new Date('2026-12-01'), zoneId: null, assetId: 5n, notes: null,
    });
    repo.findDocument.mockResolvedValueOnce(null);
    await expect(svc.updateDocument('f1', '9', {})).rejects.toBeInstanceOf(NotFoundException);
  });

  it('deletes the record and then its file', async () => {
    expect(await svc.deleteDocument('f1', '9')).toBeUndefined();
    expect(repo.deleteDocument).toHaveBeenCalledWith(9n);
    expect(uploads.removeFile).toHaveBeenCalledWith('f1/documents/a.pdf');
    uploads.removeFile.mockClear();
    repo.findDocument.mockResolvedValueOnce({ id: 9n, url: 'odd' });
    await svc.deleteDocument('f1', '9');
    expect(uploads.removeFile).not.toHaveBeenCalled();
    repo.findDocument.mockResolvedValueOnce(null);
    await expect(svc.deleteDocument('f1', '9')).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('FarmDefinitionService: what is planted in a zone', () => {
  it('lists every zone, or one zone', async () => {
    const repo = repoMock();
    const svc = new FarmDefinitionService(repo as unknown as FarmDefinitionRepository, {} as UploadsService);
    await svc.listPlants('f1');
    expect(repo.listPlants).toHaveBeenLastCalledWith('f1', undefined);
    await svc.listPlants('f1', '19');
    expect(repo.listPlants).toHaveBeenLastCalledWith('f1', 19n);
  });
});

describe('FarmDefinitionRepository', () => {
  let prisma: PrismaMock;
  let repo: FarmDefinitionRepository;
  beforeEach(() => {
    prisma = mockPrisma();
    repo = new FarmDefinitionRepository(prisma as unknown as PrismaService);
  });

  it('keeps every query inside the farm', async () => {
    await repo.listAssets('f1', false);
    expect(prisma.farmAsset.findMany.mock.lastCall?.[0]).toMatchObject({ where: { farmId: 'f1', active: true } });
    await repo.listAssets('f1', true);
    expect(prisma.farmAsset.findMany.mock.lastCall?.[0]).toMatchObject({ where: { farmId: 'f1' } });
    await repo.findAsset('f1', 7n);
    expect(prisma.farmAsset.findFirst).toHaveBeenCalledWith({ where: { id: 7n, farmId: 'f1' } });
    await repo.createAsset('f1', { kind: 'pond', name: 'P' });
    expect(prisma.farmAsset.create.mock.lastCall?.[0]).toMatchObject({ data: { farmId: 'f1', kind: 'pond', name: 'P' } });
    await repo.updateAsset(7n, { working: false });
    expect(prisma.farmAsset.update.mock.lastCall?.[0]).toMatchObject({ where: { id: 7n }, data: { working: false } });
    await repo.findZone('f1', 3n);
    expect(prisma.zone.findFirst).toHaveBeenCalledWith({ where: { id: 3n, farmId: 'f1' }, select: { id: true } });
    await repo.listDocuments('f1');
    expect(prisma.farmDocument.findMany.mock.lastCall?.[0]).toMatchObject({ where: { farmId: 'f1' } });
    await repo.findDocument('f1', 9n);
    expect(prisma.farmDocument.findFirst).toHaveBeenCalledWith({ where: { id: 9n, farmId: 'f1' } });
    await repo.createDocument('f1', { title: 'T', kind: 'other', url: 'u', contentType: 'application/pdf' });
    expect(prisma.farmDocument.create.mock.lastCall?.[0]).toMatchObject({ data: { farmId: 'f1', title: 'T' } });
    await repo.updateDocument(9n, { notes: null });
    expect(prisma.farmDocument.update.mock.lastCall?.[0]).toMatchObject({ where: { id: 9n }, data: { notes: null } });
    await repo.deleteDocument(9n);
    expect(prisma.farmDocument.delete).toHaveBeenCalledWith({ where: { id: 9n } });
    await repo.listPlants('f1');
    expect(prisma.zonePlant.findMany.mock.lastCall?.[0]).toMatchObject({ where: { farmId: 'f1' } });
    expect(prisma.zonePlant.findMany.mock.lastCall?.[0].where).not.toHaveProperty('zoneId');
    await repo.listPlants('f1', 19n);
    expect(prisma.zonePlant.findMany.mock.lastCall?.[0]).toMatchObject({ where: { farmId: 'f1', zoneId: 19n } });
  });
});

describe('controllers', () => {
  const farm = { farmId: 'f1', principal: { kind: 'member', userId: 'u1' } } as FarmContext;
  const svc = {
    kinds: vi.fn(() => 'kinds'),
    listAssets: vi.fn(async () => 'assets'),
    createAsset: vi.fn(async () => 'a+'),
    updateAsset: vi.fn(async () => 'a~'),
    listDocuments: vi.fn(async () => 'docs'),
    createDocument: vi.fn(async () => 'd+'),
    updateDocument: vi.fn(async () => 'd~'),
    deleteDocument: vi.fn(async () => 'd-'),
    listPlants: vi.fn(async () => 'plants'),
  };
  const uploads = { createDocumentUpload: vi.fn(async () => 'signed') };

  it('infrastructure: anyone on the farm reads, Owners edit', async () => {
    const ctl = new FarmAssetsController(svc as unknown as FarmDefinitionService);
    expect(ctl.kinds()).toBe('kinds');
    expect(await ctl.list(farm, { all: true })).toBe('assets');
    expect(svc.listAssets).toHaveBeenLastCalledWith('f1', true);
    await ctl.list(farm, {});
    expect(svc.listAssets).toHaveBeenLastCalledWith('f1', false);
    expect(await ctl.create(farm, { kind: 'pond', name: 'P' })).toBe('a+');
    expect(await ctl.update(farm, '7', { working: false })).toBe('a~');
    expect(svc.updateAsset).toHaveBeenCalledWith('f1', '7', { working: false });
    const r = new Reflector();
    expect(r.get(PERMISSIONS_KEY, FarmAssetsController.prototype.list)).toBeUndefined();
    expect(r.get(PERMISSIONS_KEY, FarmAssetsController.prototype.create)).toEqual(['setup:write']);
    expect(r.get(PERMISSIONS_KEY, FarmAssetsController.prototype.update)).toEqual(['setup:write']);
    expect(r.get(MEMBERS_ONLY_KEY, FarmAssetsController.prototype.update)).toBe(true);
  });

  it('documents: Owners only, for reading too', async () => {
    const ctl = new FarmDocumentsController(svc as unknown as FarmDefinitionService, uploads as unknown as UploadsService);
    expect(await ctl.upload(farm, { contentType: 'application/pdf' })).toBe('signed');
    expect(uploads.createDocumentUpload).toHaveBeenCalledWith('f1', 'application/pdf');
    expect(await ctl.list(farm)).toBe('docs');
    expect(await ctl.create(farm, { title: 'T', kind: 'other', url: 'u', contentType: 'image/jpeg' })).toBe('d+');
    expect(svc.createDocument).toHaveBeenLastCalledWith('f1', 'u1', expect.anything());
    await ctl.create({ farmId: 'f1', principal: { kind: 'worker', workerId: 'w', name: 'W' } } as FarmContext, { title: 'T', kind: 'other', url: 'u', contentType: 'image/jpeg' });
    expect(svc.createDocument).toHaveBeenLastCalledWith('f1', undefined, expect.anything());
    expect(await ctl.update(farm, '9', { title: 'X' })).toBe('d~');
    expect(await ctl.remove(farm, '9')).toBeUndefined();
    expect(svc.deleteDocument).toHaveBeenCalledWith('f1', '9');
    const r = new Reflector();
    expect(r.get(PERMISSIONS_KEY, FarmDocumentsController)).toEqual(['setup:write']);
    expect(r.get(MEMBERS_ONLY_KEY, FarmDocumentsController)).toBe(true);
  });

  it('zone plants: anyone who can see the field reads them', async () => {
    const ctl = new ZonePlantsController(svc as unknown as FarmDefinitionService);
    expect(await ctl.list(farm, { zoneId: '19' })).toBe('plants');
    expect(svc.listPlants).toHaveBeenLastCalledWith('f1', '19');
    await ctl.list(farm, {});
    expect(svc.listPlants).toHaveBeenLastCalledWith('f1', undefined);
    expect(new Reflector().get(PERMISSIONS_KEY, ZonePlantsController.prototype.list)).toEqual(['field:read']);
  });
});

describe('DTOs', () => {
  it('zone plants', async () => {
    expect((await check(ZonePlantsQueryDto, {})).errors).toEqual([]);
    expect((await check(ZonePlantsQueryDto, { zoneId: '19' })).errors).toEqual([]);
    expect((await check(ZonePlantsQueryDto, { zoneId: 'x' })).properties).toEqual(['zoneId']);
  });

  it('infrastructure', async () => {
    expect((await check(CreateAssetDto, { kind: 'tubewell', name: 'Tubewell 1', zoneId: 3, installedOn: '2024-03-01' })).errors).toEqual([]);
    expect((await check(CreateAssetDto, { kind: 'rocket', name: '', zoneId: 'x', installedOn: 'soon' })).properties.sort()).toEqual(['installedOn', 'kind', 'name', 'zoneId']);
    expect((await check(UpdateAssetDto, { zoneId: null, sourceId: null, details: null, installedOn: null, active: false })).errors).toEqual([]);
    expect((await check(UpdateAssetDto, { working: 'yes' })).properties).toEqual(['working']);
  });

  it('documents', async () => {
    expect((await check(CreateDocumentDto, { title: 'Lease', kind: 'lease', url: 'u', contentType: 'application/pdf', expiresOn: '2027-01-01' })).errors).toEqual([]);
    expect((await check(CreateDocumentDto, { title: 'L', kind: 'lease', url: 'u', contentType: 'text/html' })).properties).toEqual(['contentType']);
    expect((await check(UpdateDocumentDto, { expiresOn: null, datedOn: null, zoneId: null, assetId: null, notes: null })).errors).toEqual([]);
    expect((await check(DocumentUploadDto, { contentType: 'application/pdf' })).errors).toEqual([]);
    expect((await check(DocumentUploadDto, { contentType: 'application/zip' })).properties).toEqual(['contentType']);
  });
});
