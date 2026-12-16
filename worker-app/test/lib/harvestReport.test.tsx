import { act, renderHook, waitFor } from '@testing-library/react-native';
import { Platform, Share } from 'react-native';
import { leftLine, rangePresets, shareReport, useHarvestReport } from '../../src/lib/harvestReport';
import { ApiError, api } from '../../src/lib/api';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/api', () => {
  const actual = jest.requireActual('../../src/lib/api');
  return { ...actual, api: { harvestShareStatus: jest.fn(), harvestShare: jest.fn(), harvestShareSaved: jest.fn(), deleteHarvestShare: jest.fn() } };
});
const mockDownload = jest.fn();
jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
    }
    static downloadFileAsync = (...a: unknown[]) => mockDownload(...a);
  }
  return { File, Paths: { cache: { uri: 'file:///cache' } } };
});

const status = { perWeek: 10, used: 3, left: 7, resetsAt: '2026-12-20T18:30:00.000Z', ai: true };
const report = {
  url: 'https://api/v1/photos?p=f1/reports/a.png&e=1&s=x',
  from: '2026-10-01',
  to: '2026-12-15',
  title: 'Autumn harvest',
  headline: 'Okra led.',
  highlights: ['A', 'B'],
  weightKg: 160,
  ai: true,
  left: 6,
  perWeek: 10,
};
const OS = Platform.OS;
const g = globalThis as unknown as Record<string, unknown>;

beforeEach(() => {
  ownerState.farm = ownerFarm;
  (api.harvestShareStatus as jest.Mock).mockReset().mockResolvedValue(status);
  (api.harvestShare as jest.Mock).mockReset().mockResolvedValue(report);
  (api.harvestShareSaved as jest.Mock).mockReset().mockResolvedValue([]);
  (api.deleteHarvestShare as jest.Mock).mockReset().mockResolvedValue(undefined);
  mockDownload.mockReset();
});
afterEach(() => {
  Platform.OS = OS;
  jest.restoreAllMocks();
});

test('quick picks follow the farm calendar', () => {
  expect(rangePresets('2026-12-16')).toEqual([
    { value: 'this-month', en: 'This month', from: '2026-12-01', to: '2026-12-16' },
    { value: 'last-month', en: 'Last month', from: '2026-11-01', to: '2026-11-30' },
    { value: 'three-months', en: 'Last 3 months', from: '2026-10-01', to: '2026-12-16' },
    { value: 'this-year', en: 'This year', from: '2026-01-01', to: '2026-12-16' },
  ]);
  const jan = rangePresets('2026-01-05');
  expect(jan[1]).toMatchObject({ from: '2025-12-01', to: '2025-12-31' });
  expect(jan[2]).toMatchObject({ from: '2025-11-01' });
});

test("says what's left this week", () => {
  expect(leftLine({ left: 7, perWeek: 10 })).toBe('7 of 10 reports left this week');
  expect(leftLine({ left: 0, perWeek: 10 })).toBe('All 10 reports used this week. More from Monday.');
  expect(leftLine({ left: 0, perWeek: 0 })).toBe('Harvest reports are off for this farm.');
});

describe('shareReport', () => {
  test('iPhone: downloads the picture and shares the file', async () => {
    Platform.OS = 'ios';
    mockDownload.mockResolvedValue({ uri: 'file:///cache/harvest-report.png' });
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
    expect(await shareReport(report)).toBe('shared');
    expect(mockDownload).toHaveBeenCalledWith(report.url, expect.objectContaining({ uri: 'file:///cache/harvest-report-2026-10-01-to-2026-12-15.png' }), { idempotent: true });
    expect(share).toHaveBeenCalledWith({ url: 'file:///cache/harvest-report.png' });
    share.mockResolvedValue({ action: Share.dismissedAction, activityType: undefined });
    expect(await shareReport(report)).toBe('cancelled');
  });

  test('Android: shares the link', async () => {
    Platform.OS = 'android';
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
    expect(await shareReport(report)).toBe('link');
    expect(share).toHaveBeenCalledWith({ message: `Autumn harvest\n${report.url}` });
    share.mockResolvedValue({ action: Share.dismissedAction, activityType: undefined });
    expect(await shareReport(report)).toBe('cancelled');
  });

  test('web: shares the file where the browser can, else saves it', async () => {
    Platform.OS = 'web';
    const blob = { size: 3 };
    const saved = { fetch: g.fetch, navigator: g.navigator, document: g.document, File: g.File, URL: g.URL };
    g.fetch = jest.fn(async () => ({ blob: async () => blob }));
    g.File = class {
      constructor(
        public parts: unknown[],
        public name: string,
        public o: object,
      ) {}
    };
    const share = jest.fn(async () => undefined);
    g.navigator = { canShare: () => true, share };
    expect(await shareReport(report)).toBe('shared');
    expect(share).toHaveBeenCalledWith({ files: [expect.objectContaining({ name: 'harvest-report-2026-10-01-to-2026-12-15.png' })], title: 'Autumn harvest' });
    share.mockRejectedValueOnce(new Error('AbortError'));
    expect(await shareReport(report)).toBe('cancelled');
    // A computer's browser: saved as a download.
    const a = { href: '', download: '', click: jest.fn() };
    g.navigator = { canShare: () => false };
    g.document = { createElement: () => a };
    const revoke = jest.fn();
    g.URL = { createObjectURL: () => 'blob:x', revokeObjectURL: revoke };
    expect(await shareReport(report)).toBe('saved');
    expect(a).toMatchObject({ href: 'blob:x', download: 'harvest-report-2026-10-01-to-2026-12-15.png' });
    expect(a.click).toHaveBeenCalled();
    expect(revoke).toHaveBeenCalledWith('blob:x');
    g.navigator = undefined;
    expect(await shareReport(report)).toBe('saved');
    Object.assign(g, saved);
  });
});

describe('useHarvestReport', () => {
  test("loads the week's count and makes a report", async () => {
    const { result } = await renderHook(() => useHarvestReport());
    await waitFor(() => expect(result.current.status).toEqual(status));
    expect(result.current.allowed).toBe(true);
    expect(api.harvestShareStatus).toHaveBeenCalledWith('gtok', 'f1');
    await act(async () => {
      await result.current.make('2026-10-01', '2026-12-15');
    });
    expect(api.harvestShare).toHaveBeenCalledWith('gtok', 'f1', '2026-10-01', '2026-12-15', false);
    await act(async () => {
      await result.current.make('2026-10-01', '2026-12-15', true);
    });
    expect(api.harvestShare).toHaveBeenLastCalledWith('gtok', 'f1', '2026-10-01', '2026-12-15', true);
    expect(result.current.report).toEqual(report);
    expect(result.current.status).toMatchObject({ left: 6, used: 4 });
    expect(result.current.busy).toBe(false);
  });

  test("shows the server's refusal; a count it can't load stays unknown", async () => {
    (api.harvestShareStatus as jest.Mock).mockRejectedValue(new ApiError('No internet connection', 0));
    (api.harvestShare as jest.Mock).mockRejectedValue(new ApiError('Your farm has made 10 harvest reports this week.', 429));
    const { result } = await renderHook(() => useHarvestReport());
    await act(async () => {
      await result.current.make('2026-10-01', '2026-12-15');
    });
    expect(result.current.error).toBe('Your farm has made 10 harvest reports this week.');
    expect(result.current.status).toBeNull();
    expect(result.current.report).toBeNull();
    // Made after all: the unknown count stays unknown.
    (api.harvestShare as jest.Mock).mockResolvedValue(report);
    await act(async () => {
      await result.current.make('2026-10-01', '2026-12-15');
    });
    expect(result.current.report).toEqual(report);
    expect(result.current.status).toBeNull();
    expect(result.current.error).toBeNull();
  });

  test('lists saved reports, opens one again and deletes one', async () => {
    const one = { id: '5', from: '2026-10-01', to: '2026-12-15', title: 'Autumn', headline: 'h', weightKg: 9, photos: 2, ai: true, url: 'https://api/a.png', madeOn: '2026-12-16' };
    const two = { ...one, id: '6', url: 'https://api/b.png' };
    (api.harvestShareSaved as jest.Mock).mockResolvedValue([one, two]);
    const { result } = await renderHook(() => useHarvestReport());
    await waitFor(() => expect(result.current.saved).toEqual([one, two]));
    expect(api.harvestShareSaved).toHaveBeenCalledWith('gtok', 'f1');
    await waitFor(() => expect(result.current.status).toEqual(status));
    await act(async () => result.current.open(one));
    expect(result.current.report).toEqual({ ...one, highlights: [], cached: true, left: 7, perWeek: 10 });
    // Deleting another keeps the open one; deleting the open one closes it.
    await act(async () => result.current.remove(two));
    expect(api.deleteHarvestShare).toHaveBeenCalledWith('gtok', 'f1', '6');
    expect(result.current.saved).toEqual([one]);
    expect(result.current.report?.url).toBe(one.url);
    await act(async () => result.current.remove(one));
    expect(result.current.saved).toEqual([]);
    expect(result.current.report).toBeNull();
    (api.deleteHarvestShare as jest.Mock).mockRejectedValueOnce(new ApiError('No internet connection', 0));
    await act(async () => result.current.remove(one));
    expect(result.current.error).toBe('No internet connection');
    // A new report refreshes the list; a saved one answered again doesn't.
    (api.harvestShareSaved as jest.Mock).mockClear();
    (api.harvestShare as jest.Mock).mockResolvedValueOnce({ ...report, cached: true });
    await act(async () => {
      await result.current.make('2026-10-01', '2026-12-15');
    });
    expect(api.harvestShareSaved).not.toHaveBeenCalled();
    await act(async () => {
      await result.current.make('2026-10-01', '2026-12-15');
    });
    expect(api.harvestShareSaved).toHaveBeenCalledTimes(1);
  });

  test("a list it can't load stays unknown; opening before the count says 0 left", async () => {
    (api.harvestShareSaved as jest.Mock).mockRejectedValue(new ApiError('No internet connection', 0));
    (api.harvestShareStatus as jest.Mock).mockRejectedValue(new ApiError('No internet connection', 0));
    const { result } = await renderHook(() => useHarvestReport());
    await act(async () => undefined);
    expect(result.current.saved).toBeNull();
    const one = { id: '5', from: '2026-10-01', to: '2026-12-15', title: 'Autumn', headline: 'h', weightKg: 9, photos: 0, ai: true, url: 'u', madeOn: '2026-12-16' };
    await act(async () => result.current.open(one));
    expect(result.current.report).toMatchObject({ left: 0, perWeek: 0 });
    await act(async () => result.current.remove(one));
    expect(result.current.saved).toEqual([]);
  });

  test('a Viewer may not; nothing is asked', async () => {
    ownerState.farm = { ...ownerFarm, role: 'viewer', permissions: undefined };
    const { result } = await renderHook(() => useHarvestReport());
    expect(result.current.allowed).toBe(false);
    expect(api.harvestShareStatus).not.toHaveBeenCalled();
  });

  test('an answer after leaving is dropped', async () => {
    let answer: (s: unknown) => void = () => undefined;
    let list: (s: unknown) => void = () => undefined;
    (api.harvestShareStatus as jest.Mock).mockReturnValue(new Promise((r) => (answer = r)));
    (api.harvestShareSaved as jest.Mock).mockReturnValue(new Promise((r) => (list = r)));
    const { result, unmount } = await renderHook(() => useHarvestReport());
    await unmount();
    await act(async () => {
      answer(status);
      list([]);
    });
    expect(result.current.status).toBeNull();
    expect(result.current.saved).toBeNull();
  });
});
