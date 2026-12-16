import { useCallback, useEffect, useState } from 'react';
import { Platform, Share } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { ApiError, api } from './api';
import { useOwner } from './owner';
import { farmCan } from './permissions';
import { shiftDate } from './records/format';
import type { HarvestShare, HarvestShareSaved, HarvestShareStatus } from './types';

/*
 * Shareable harvest report (Gagan, Dec 2026: "share a report of selected
 * duration for harvest… beautiful… use AI… cap on 10 reports per week").
 * The API makes the picture (`POST /v1/reports/harvest-share`) and keeps
 * the weekly count; the app picks the days, shows the picture and hands it
 * to the phone's share sheet.
 */

export interface RangePreset {
  value: string;
  en: string;
  from: string;
  to: string;
}

/** Quick picks, counted on the farm's calendar: this month, last month, last 3 months, this year. */
export function rangePresets(today: string): RangePreset[] {
  const monthStart = `${today.slice(0, 7)}-01`;
  const lastMonthEnd = shiftDate(monthStart, -1);
  const lastMonthStart = `${lastMonthEnd.slice(0, 7)}-01`;
  const threeAgo = new Date(`${monthStart}T12:00:00Z`);
  threeAgo.setUTCMonth(threeAgo.getUTCMonth() - 2);
  return [
    { value: 'this-month', en: 'This month', from: monthStart, to: today },
    { value: 'last-month', en: 'Last month', from: lastMonthStart, to: lastMonthEnd },
    { value: 'three-months', en: 'Last 3 months', from: threeAgo.toISOString().slice(0, 10), to: today },
    { value: 'this-year', en: 'This year', from: `${today.slice(0, 4)}-01-01`, to: today },
  ];
}

/** "7 of 10 reports left this week", or when more come back. */
export function leftLine(s: Pick<HarvestShareStatus, 'left' | 'perWeek'>): string {
  if (s.perWeek === 0) return 'Harvest reports are off for this farm.';
  return s.left > 0 ? `${s.left} of ${s.perWeek} reports left this week` : `All ${s.perWeek} reports used this week. More from Monday.`;
}

/** What `shareReport` did. */
export type Shared = 'shared' | 'saved' | 'link' | 'cancelled';

/**
 * Hands the picture to the phone: the web app shares the image file where
 * the browser can (phones) or saves it (computers); the iPhone app shares
 * the downloaded file; the Android app shares the link (its share sheet
 * takes only text without a new native module).
 */
export async function shareReport(report: Pick<HarvestShare, 'url' | 'title' | 'from' | 'to'>): Promise<Shared> {
  const name = `harvest-report-${report.from}-to-${report.to}.png`;
  if (Platform.OS === 'web') {
    const blob = await (await fetch(report.url)).blob();
    const nav = (globalThis as { navigator?: { canShare?: (d: unknown) => boolean; share?: (d: unknown) => Promise<void> } }).navigator;
    const file = new globalThis.File([blob], name, { type: 'image/png' });
    if (nav?.canShare?.({ files: [file] }) && nav.share) {
      try {
        await nav.share({ files: [file], title: report.title });
        return 'shared';
      } catch {
        return 'cancelled';
      }
    }
    const doc = (globalThis as { document?: { createElement: (t: string) => { href: string; download: string; click: () => void } } }).document;
    const href = URL.createObjectURL(blob);
    const a = doc!.createElement('a');
    a.href = href;
    a.download = name;
    a.click();
    URL.revokeObjectURL(href);
    return 'saved';
  }
  if (Platform.OS === 'ios') {
    const file = await File.downloadFileAsync(report.url, new File(Paths.cache, name), { idempotent: true });
    const r = await Share.share({ url: file.uri });
    return r.action === Share.dismissedAction ? 'cancelled' : 'shared';
  }
  const r = await Share.share({ message: `${report.title}\n${report.url}` });
  return r.action === Share.dismissedAction ? 'cancelled' : 'link';
}

/**
 * The report screen's data: this week's count and making a report. Only
 * people who may add harvests (`field:write`; the API also needs a Google
 * sign-in). null `status` while loading or offline. `saved`: the farm's
 * kept reports (null while loading or offline), opened again with `open`.
 */
export function useHarvestReport() {
  const { farm, token } = useOwner();
  const farmId = farm && farmCan(farm, 'field:write') ? farm.id : null;
  const [status, setStatus] = useState<HarvestShareStatus | null>(null);
  const [report, setReport] = useState<HarvestShare | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<HarvestShareSaved[] | null>(null);

  const loadSaved = useCallback(async () => {
    try {
      setSaved(await api.harvestShareSaved(await token(), farmId as string));
    } catch {
      // The list is shown again on the next visit.
    }
  }, [farmId, token]);

  useEffect(() => {
    if (!farmId) return;
    let live = true;
    void (async () => {
      try {
        const s = await api.harvestShareStatus(await token(), farmId);
        if (live) setStatus(s);
      } catch {
        // The count is a hint; making a report still says if the week is used up.
      }
    })();
    void (async () => {
      try {
        const list = await api.harvestShareSaved(await token(), farmId);
        if (live) setSaved(list);
      } catch {
        // The list is shown again on the next visit.
      }
    })();
    return () => {
      live = false;
    };
  }, [farmId, token]);

  const make = useCallback(
    async (from: string, to: string, photos = false) => {
      setBusy(true);
      setError(null);
      try {
        const r = await api.harvestShare(await token(), farmId as string, from, to, photos);
        setReport(r);
        setStatus((s) => (s ? { ...s, left: r.left, used: r.perWeek - r.left } : s));
        if (!r.cached) void loadSaved();
      } catch (e) {
        setError((e as ApiError).message);
      } finally {
        setBusy(false);
      }
    },
    [farmId, token, loadSaved],
  );

  /** Show a saved report again (its picture and Share). */
  const open = useCallback(
    (r: HarvestShareSaved) => {
      setError(null);
      setReport({ ...r, highlights: [], cached: true, left: status?.left ?? 0, perWeek: status?.perWeek ?? 0 });
    },
    [status],
  );

  /** Delete a saved report (and its picture on the server). */
  const remove = useCallback(
    async (r: HarvestShareSaved) => {
      setError(null);
      try {
        await api.deleteHarvestShare(await token(), farmId as string, r.id);
        setSaved((list) => (list ?? []).filter((x) => x.id !== r.id));
        setReport((cur) => (cur?.url === r.url ? null : cur));
      } catch (e) {
        setError((e as ApiError).message);
      }
    },
    [farmId, token],
  );

  return { allowed: !!farmId, status, report, error, busy, make, saved, open, remove };
}
