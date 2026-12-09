import { act, renderHook, waitFor } from '@testing-library/react-native';
import { ApiError, api, uploadPhoto } from '../../src/lib/api';
import { pickFromGallery, pickPhoto } from '../../src/lib/device';
import { DOCUMENT_SOURCES, pickDocumentFile } from '../../src/lib/documentFile';
import * as web from '../../src/lib/documentFile.web';
import { ASSET_KINDS, DOCUMENT_KINDS, assetLine, kindLabel } from '../../src/lib/farmKinds';
import { useFarmDocuments } from '../../src/lib/useFarmDocuments';
import type { FarmAsset } from '../../src/lib/types';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/device', () => {
  const g = jest.fn();
  return ({ pickPhoto: jest.fn(), pickFromGallery: g, pickMedia: jest.fn(async () => ({ picked: (await g()) ?? [], skipped: 0 })), recordVideo: jest.fn(async () => ({ picked: [], skipped: 0 })) });
});
jest.mock('../../src/lib/api', () => ({
  ...jest.requireActual('../../src/lib/api'),
  uploadPhoto: jest.fn(),
  api: { documents: jest.fn(), documentUpload: jest.fn(), addDocument: jest.fn(), updateDocument: jest.fn(), deleteDocument: jest.fn() },
}));
type Fn = 'documents' | 'documentUpload' | 'addDocument' | 'updateDocument' | 'deleteDocument';
const mockApi = api as unknown as Record<Fn, jest.Mock>;
const mockUpload = uploadPhoto as jest.Mock;

describe('farm kinds', () => {
  test('labels, unknown kinds as themselves', () => {
    expect(kindLabel(ASSET_KINDS, 'shade_net')).toBe('Shade net');
    expect(kindLabel(DOCUMENT_KINDS, 'new_kind')).toBe('new_kind');
  });

  test('an item line: kind, zone, water source, not working', () => {
    const a = { kind: 'drip', name: 'Drip', zone: { id: '3', name: 'Food forest' }, source: { id: '7', name: 'Tubewell 1', kind: 'tubewell' }, working: false } as FarmAsset;
    expect(assetLine(a)).toBe('Drip irrigation · Food forest · fed by Tubewell 1 · not working');
    expect(assetLine({ ...a, zone: null, source: null, working: true })).toBe('Drip irrigation');
  });
});

describe('picking a document file on a phone', () => {
  test('camera or gallery photo; null when cancelled', async () => {
    expect(DOCUMENT_SOURCES.map((s) => s.key)).toEqual(['camera', 'gallery']);
    (pickPhoto as jest.Mock).mockResolvedValueOnce({ uri: 'kept:1', mimeType: 'image/jpeg', takenAt: 'x' }).mockResolvedValueOnce(null);
    expect(await pickDocumentFile('camera')).toEqual({ uri: 'kept:1', mimeType: 'image/jpeg' });
    expect(await pickDocumentFile('camera')).toBeNull();
    (pickFromGallery as jest.Mock).mockResolvedValueOnce([{ uri: 'kept:2', mimeType: 'image/png' }]).mockResolvedValueOnce([]);
    expect(await pickDocumentFile('gallery')).toEqual({ uri: 'kept:2', mimeType: 'image/png' });
    expect(await pickDocumentFile('gallery')).toBeNull();
  });
});

describe('picking a document file in the web app', () => {
  let input: { type: string; accept: string; files: { type: string; name: string }[] | null; listeners: Record<string, () => void>; addEventListener: jest.Mock; click: jest.Mock };
  beforeEach(() => {
    input = {
      type: '',
      accept: '',
      files: null,
      listeners: {},
      addEventListener: jest.fn((name: string, f: () => void) => (input.listeners[name] = f)),
      click: jest.fn(),
    };
    (globalThis as unknown as { document: unknown }).document = { createElement: () => input };
    URL.createObjectURL = jest.fn(() => 'blob:doc');
  });
  afterEach(() => {
    delete (globalThis as unknown as { document?: unknown }).document;
  });

  test('a PDF or photo is picked; anything else, nothing or cancel gives null', async () => {
    expect(web.DOCUMENT_SOURCES.map((s) => s.key)).toEqual(['file']);
    let got = web.pickDocumentFile();
    expect(input.type).toBe('file');
    expect(input.accept).toContain('application/pdf');
    expect(input.click).toHaveBeenCalled();
    input.files = [{ type: 'application/pdf', name: 'lease.pdf' }];
    input.listeners.change();
    expect(await got).toEqual({ uri: 'blob:doc', mimeType: 'application/pdf', name: 'lease.pdf' });

    got = web.pickDocumentFile();
    input.files = [{ type: 'application/zip', name: 'x.zip' }];
    input.listeners.change();
    expect(await got).toBeNull();

    got = web.pickDocumentFile();
    input.files = [];
    input.listeners.change();
    expect(await got).toBeNull();

    got = web.pickDocumentFile();
    input.listeners.cancel();
    expect(await got).toBeNull();
  });
});

describe('useFarmDocuments', () => {
  const doc = { id: '1', title: 'Khasra' };
  beforeEach(() => {
    Object.values(mockApi).forEach((f) => f.mockReset());
    mockUpload.mockReset();
    ownerState.token.mockReset().mockResolvedValue('gtok');
    ownerState.farm = ownerFarm;
    mockApi.documents.mockResolvedValue([doc]);
  });

  test('loads the documents; nothing while signed out', async () => {
    const { result } = await renderHook(() => useFarmDocuments());
    await waitFor(() => expect(result.current.documents).toEqual([doc]));
    expect(mockApi.documents).toHaveBeenCalledWith('gtok', 'f1');
    ownerState.farm = null;
    mockApi.documents.mockClear();
    await renderHook(() => useFarmDocuments());
    expect(mockApi.documents).not.toHaveBeenCalled();
  });

  test('no signal is offline; a refusal is an error; a good refresh clears both', async () => {
    mockApi.documents.mockRejectedValueOnce(new ApiError('No internet connection', 0));
    const { result } = await renderHook(() => useFarmDocuments());
    await waitFor(() => expect(result.current.offline).toBe(true));
    mockApi.documents.mockRejectedValueOnce(new ApiError('Your role can’t do this.', 403));
    await act(() => result.current.refresh());
    expect(result.current.error).toBe('Your role can’t do this.');
    await act(() => result.current.refresh());
    expect(result.current.error).toBeNull();
    expect(result.current.offline).toBe(false);
  });

  test('a document that saved is not shown as failed when the list reload fails (tapping again added a copy)', async () => {
    const signed = { uploadUrl: 'https://s/u', method: 'PUT', headers: {}, publicUrl: 'https://s/public/farm-photos/f1/documents/a.pdf' };
    mockApi.documentUpload.mockResolvedValue(signed);
    mockUpload.mockResolvedValue(signed.publicUrl);
    const { result } = await renderHook(() => useFarmDocuments());
    await waitFor(() => expect(result.current.documents).toEqual([doc]));
    mockApi.documents.mockRejectedValue(new ApiError('No internet connection', 0));
    await act(async () => {
      expect(await result.current.add({ uri: 'blob:1', mimeType: 'application/pdf' }, { title: 'Lease', kind: 'lease' })).toBeNull();
    });
    await waitFor(() => expect(result.current.offline).toBe(true));
  });

  test('adds (upload, then record), updates and deletes, then reloads; failures come back as messages', async () => {
    const signed = { uploadUrl: 'https://s/u', method: 'PUT', headers: {}, publicUrl: 'https://s/public/farm-photos/f1/documents/a.pdf' };
    mockApi.documentUpload.mockResolvedValue(signed);
    mockUpload.mockResolvedValue(signed.publicUrl);
    const { result } = await renderHook(() => useFarmDocuments());
    await waitFor(() => expect(result.current.documents).toEqual([doc]));
    mockApi.documents.mockResolvedValue([doc, { id: '2' }]);
    let answer: string | null = 'x';
    await act(async () => {
      answer = await result.current.add({ uri: 'blob:1', mimeType: 'application/pdf' }, { title: 'Lease', kind: 'lease' });
    });
    expect(answer).toBeNull();
    expect(mockApi.documentUpload).toHaveBeenCalledWith('gtok', 'f1', 'application/pdf');
    expect(mockUpload).toHaveBeenCalledWith(signed, 'blob:1');
    expect(mockApi.addDocument).toHaveBeenCalledWith('gtok', 'f1', { title: 'Lease', kind: 'lease', url: signed.publicUrl, contentType: 'application/pdf' });
    expect(result.current.documents).toEqual([doc, { id: '2' }]);
    await act(async () => {
      await result.current.update('1', { title: 'Khasra 2026' });
      await result.current.remove('2');
    });
    expect(mockApi.updateDocument).toHaveBeenCalledWith('gtok', 'f1', '1', { title: 'Khasra 2026' });
    expect(mockApi.deleteDocument).toHaveBeenCalledWith('gtok', 'f1', '2');
    mockApi.deleteDocument.mockRejectedValueOnce(new ApiError('Not found', 404));
    await act(async () => {
      answer = await result.current.remove('9');
    });
    expect(answer).toBe('Not found');
  });
});
