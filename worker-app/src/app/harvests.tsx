import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { AddMenu, OwnerScroll } from '../components/ownerNav';
import { OwnerUploads } from '../components/UploadStatus';
import { CropPicker } from '../components/CropPicker';
import { Chips, DateField, Details, EditSheet, EditorActions, Field, GroupCard, Hint, Input, Muted, OfflineLine, EntryCard, Thumbs, pullToRefresh, recordStyles as rs, UNDO_MS, useSavedNotice } from '../components/records';
import { PhotoAdd } from '../components/PhotoAdd';
import { SwipeToDelete } from '../components/SwipeToDelete';
import { whileOpen } from '../lib/liveRefresh';
import type { PendingPhoto } from '../lib/outbox';
import { Banner, Header, Screen, Tap, TextLink } from '../components/ui';
import { FeatureTip } from '../components/FeatureTip';
import { modeBadge } from '../lib/records/access';
import { ownerColors as colors } from '../components/theme';
import { GRADES, PERIODS, formatKg, formatKgShort, gradeLabel, parseKg, type Period } from '../lib/harvest';
import { formatDate } from '../lib/records/format';
import { byDay } from '../lib/records/summary';
import { useOwner } from '../lib/owner';
import { farmCan } from '../lib/permissions';
import { useCropInsights } from '../lib/useCropInsights';
import { useHarvests } from '../lib/useHarvests';
import type { Crop, Grade, HarvestFix, HarvestView } from '../lib/types';

/**
 * Owner screen, laid out like Sales: period, a light total card with the top crops (tap one, or
 * "Best months by crop", for its harvest months: `harvest-months.tsx`), then harvests by day.
 * Tap one to see it, photos first (read only); Owners and Managers fix it with the sheet's pencil
 * (kg, day, crop, grade, note, add photos, or delete; saved on the phone first, so it works offline),
 * or swipe a row left for Delete, with Undo (`useSwipeDeletes`).
 */
export default function HarvestsScreen() {
  const router = useRouter();
  const owner = useOwner();
  const [period, setPeriod] = useState<Period>('month');
  const [open, setOpenRow] = useState<HarvestView | null>(null);
  // A harvest opens read only; the pencil turns this on.
  const [editing, setEditing] = useState(false);
  const setOpen = (h: HarvestView | null) => {
    setOpenRow(h);
    setEditing(false);
  };
  const data = useHarvests(period, false);
  const insights = useCropInsights();
  const { refresh } = data;
  const { notify, notice } = useSavedNotice();
  const swiped = useSwipeDeletes(data.remove, notify);

  // Back from Add Harvest: show the new one.
  useFocusEffect(
    useCallback(() => {
      void refresh();
      return whileOpen(refresh);
    }, [refresh]),
  );

  // Wait for the saved sign-in before deciding (a reload lands here directly).
  if (!owner.ready) return null;
  if (!owner.farm) return <Redirect href="/" />;
  const canEdit = farmCan(owner.farm, 'field:write');
  const report = data.report;

  return (
    <Screen
      mode="owner"
      tab="harvest"
      fab={<AddMenu />}
    >
      <Header badge={modeBadge(owner.farm.role)} title="Harvest" />
      <OwnerScroll contentContainerStyle={rs.body} refreshControl={pullToRefresh(() => void refresh())} testID="harvests-scroll">
        {data.error ? <Banner tone="error">{data.error}</Banner> : null}
        {data.offline ? <OfflineLine saved={!!data.recent} onPress={() => void refresh()} /> : null}
        <OwnerUploads farmId={owner.farm.id} token={owner.token} onSent={refresh} />

        {farmCan(owner.farm, 'field:read') ? (
          <>
            <Chips row label="Period" options={PERIODS.map((p) => ({ value: p.value, en: p.en }))} value={period} onChange={(v) => v && setPeriod(v as Period)} />
            <View style={rs.summary} testID="harvest-summary">
              <Text style={rs.summaryLabel}>Harvested</Text>
              {report ? (
                <>
                  <Text testID="harvest-total" style={rs.summaryValue}>
                    {formatKgShort(report.totals.weightKg)}
                  </Text>
                  <Text style={rs.summaryMeta}>
                    {report.totals.count} harvest{report.totals.count === 1 ? '' : 's'}
                  </Text>
                  {report.groups.slice(0, TOP_CROPS).map((g) => (
                    <Tap
                      key={g.key}
                      onPress={() => router.push(`/harvest-months?crop=${g.key.replace('crop:', '')}`)}
                      accessibilityRole="button"
                      accessibilityLabel={`${g.label}: best months`}
                      testID={`summary-${g.key}`}
                    >
                      <View style={styles.group}>
                        <View style={rs.summaryRow}>
                          <Text style={rs.summaryRowLabel}>
                            {g.label} <Text style={styles.count}>×{g.count}</Text>
                          </Text>
                          <Text style={rs.summaryRowValue}>{formatKgShort(g.weightKg)} ›</Text>
                        </View>
                        <View style={[rs.bar, { width: `${Math.max(4, Math.round((g.weightKg / Math.max(report.totals.weightKg, 0.001)) * 100))}%` }]} />
                      </View>
                    </Tap>
                  ))}
                  {report.groups.length === 0 ? <Muted>No harvests in this period.</Muted> : null}
                  <TextLink
                    label={report.groups.length > TOP_CROPS ? `${report.groups.length - TOP_CROPS} more crop${report.groups.length - TOP_CROPS === 1 ? '' : 's'} · Best months by crop` : 'Best months by crop'}
                    icon="calendar"
                    onPress={() => router.push('/harvest-months')}
                  />
                </>
              ) : (
                <Muted>{data.offline ? 'Shows when there is signal.' : 'Loading…'}</Muted>
              )}
            </View>
            <FeatureTip id="2026-12-best-months" />
          </>
        ) : null}

        {data.recent?.length === 0 ? (
          <Muted>
            {canEdit
              ? 'No harvests yet. Tap “+ Add”, then Harvest. Workers’ harvests show here as soon as they save them.'
              : 'No harvests yet. They show here as soon as someone adds one.'}
          </Muted>
        ) : null}
        {byDay((data.recent ?? []).filter((h) => !swiped.hidden.has(h.id)), (h) => h.harvestDate).map((g) => (
          <GroupCard key={g.day} title={formatDate(g.day)} note={dayTotal(g.rows)}>
            {g.rows.map((h) => (
              <SwipeToDelete key={h.id} label={`${h.crop.name} ${formatKg(h.weightKg)}`} onDelete={canEdit ? () => swiped.remove(h.id) : undefined} testID={`harvest-${h.id}`}>
                <EntryCard flat title={h.crop.name} value={formatKgShort(h.weightKg)} {...harvestEntry(h)} onPress={() => setOpen(h)} />
              </SwipeToDelete>
            ))}
          </GroupCard>
        ))}
      </OwnerScroll>
      <EditSheet visible={!!open} title={open ? `${open.crop.name} · ${formatKg(open.weightKg)}` : ''} onClose={() => setOpen(null)} onEdit={open && canEdit && !editing ? () => setEditing(true) : undefined}>
        {open && canEdit && editing ? (
          <HarvestEditor
            key={open.id}
            harvest={open}
            crops={data.crops ?? []}
            ranked={[...new Set((data.recent as HarvestView[]).map((h) => h.crop.id))]} // a harvest is open, so the list is there
            onCancel={() => setEditing(false)}
            onSave={async (fix, photos) => {
              const changed = Object.keys(fix).length > 0 || photos.length > 0;
              const error = changed ? await data.fix(open.id, fix, photos) : null;
              if (!error) {
                setOpen(null);
                if (changed) notify('Harvest saved');
              }
              return error;
            }}
            onDelete={async () => {
              const error = await data.remove(open.id);
              if (!error) {
                setOpen(null);
                notify('Harvest deleted');
              }
              return error;
            }}
          />
        ) : open ? (
          <HarvestDetails harvest={open} insight={insights[open.crop.id]} />
        ) : null}
      </EditSheet>
      {notice}
    </Screen>
  );
}

/**
 * Swipe-to-delete with Undo (Gagan, Dec 2026: "make harvest delete easy").
 * A swiped harvest leaves the list at once and "Harvest deleted · Undo"
 * shows; the delete itself (`useHarvests().remove`, through the outbox) is
 * queued only when the Undo has gone (`UNDO_MS`), so Undo never has to take
 * back something already sent. Leaving the screen queues the waiting ones
 * at once. A refused delete brings the row back with the reason.
 */
export function useSwipeDeletes(remove: (id: string) => Promise<string | null>, notify: (text: string, undo?: () => void) => void) {
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  // The latest remove (it closes over the current list).
  const removeRef = useRef(remove);
  useEffect(() => {
    removeRef.current = remove;
  }, [remove]);
  const show = useCallback((id: string) => {
    setHidden((was) => {
      const next = new Set(was);
      next.delete(id);
      return next;
    });
  }, []);
  const commit = useCallback(
    async (id: string) => {
      timers.current.delete(id);
      const error = await removeRef.current(id);
      show(id);
      if (error) notify(error);
    },
    [notify, show],
  );
  useEffect(() => {
    const waiting = timers.current;
    return () => {
      for (const [id, timer] of waiting) {
        clearTimeout(timer);
        void removeRef.current(id);
      }
      waiting.clear();
    };
  }, []);
  const removeLater = useCallback(
    (id: string) => {
      setHidden((was) => new Set(was).add(id));
      timers.current.set(id, setTimeout(() => void commit(id), UNDO_MS));
      notify('Harvest deleted', () => {
        clearTimeout(timers.current.get(id));
        timers.current.delete(id);
        show(id);
      });
    },
    [commit, notify, show],
  );
  return { hidden, remove: removeLater };
}

/** Crops listed in the summary; the rest are one tap away on Best months (Gagan, Dec 2026: shorter). */
export const TOP_CROPS = 3;

/** A day's heading note: "4 kg", or "9 kg · 3 harvests". */
export function dayTotal(rows: HarvestView[]): string {
  const kg = formatKgShort(rows.reduce((sum, h) => sum + h.weightKg, 0));
  return rows.length > 1 ? `${kg} · ${rows.length} harvests` : kg;
}

/** A harvest's row line, "Grade: High · By Ramesh · 1 photo · Tender" (`EntryCard`). */
export function harvestEntry(h: HarvestView) {
  const grade = gradeLabel(h.quality);
  return { details: [grade && `Grade: ${grade}`], by: h.enteredByLabel, photos: h.photos.length, note: h.notes };
}

/**
 * One harvest in the sheet, read only: photos first, then day, weight, grade,
 * the crop's line from the monthly farm review (Owners and Managers, with a
 * link to the Farm review screen), note, who.
 */
function HarvestDetails({ harvest: h, insight }: { harvest: HarvestView; insight?: string }) {
  const router = useRouter();
  return (
    <>
      <Details
        photos={h.photos.map((p) => p.url)}
        rows={[
          ['Date', formatDate(h.harvestDate)],
          ['Weight', formatKg(h.weightKg)],
          ['Grade', gradeLabel(h.quality)],
          ['Farm review', insight],
        ]}
        note={h.notes}
        by={`By ${h.enteredByLabel}`}
      />
      {insight ? <TextLink label="See farm review" onPress={() => router.push('/farm-review' as never)} /> : null}
    </>
  );
}

/** Only what changed, so a fix sent later doesn't overwrite other edits. */
export function harvestChanges(h: HarvestView, f: { kg: number; date: string; cropId: string; grade: Grade | null; note: string }): HarvestFix {
  const fix: HarvestFix = {};
  if (f.kg !== h.weightKg) fix.weightKg = f.kg;
  if (f.date !== h.harvestDate.slice(0, 10)) fix.harvestDate = f.date;
  if (f.cropId !== h.crop.id) fix.cropId = f.cropId;
  if (f.grade !== h.quality) fix.quality = f.grade;
  const note = f.note.trim() || null;
  if (note !== h.notes) fix.notes = note;
  return fix;
}

/** Fix a harvest: kilograms, day, crop, grade, note, add photos; or delete it (asks first). */
function HarvestEditor(props: {
  harvest: HarvestView;
  crops: Crop[];
  /** Crop ids to offer first (the farm's recent harvests). */
  ranked: string[];
  /** The changed fields, and any photos added (the harvest's own photos stay). */
  onSave: (fix: HarvestFix, photos: PendingPhoto[]) => Promise<string | null>;
  onCancel: () => void;
  onDelete: () => Promise<string | null>;
}) {
  const h = props.harvest;
  const [kg, setKg] = useState(String(h.weightKg));
  const [date, setDate] = useState(h.harvestDate.slice(0, 10));
  const [cropId, setCropId] = useState(h.crop.id);
  const [grade, setGrade] = useState<Grade | null>(h.quality);
  const [note, setNote] = useState(h.notes ?? '');
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [hint, setHint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The harvest's own crop stays pickable even if it was hidden since.
  const crops = props.crops.some((c) => c.id === h.crop.id) ? props.crops : [h.crop, ...props.crops];

  async function save() {
    const weight = parseKg(kg);
    if (!weight) return setHint('Enter the kilograms');
    setHint(null);
    setError(await props.onSave(harvestChanges(h, { kg: weight, date, cropId, grade, note }), photos));
  }

  return (
    <View style={rs.editor}>
      <Field en="Kilograms">
        <Input label="Kilograms" value={kg} onChangeText={setKg} keyboardType="decimal-pad" suffix="kg" big />
      </Field>
      <Field en="Date">
        <DateField value={date} onChange={setDate} />
      </Field>
      <Field en="Crop">
        <CropPicker crops={crops} ranked={props.ranked} value={cropId} onChange={(v) => setCropId(v as string)} />
      </Field>
      <Field en="Grade">
        <Chips label="Grade" options={GRADES.map((g) => ({ value: g.value, en: g.en }))} value={grade} onChange={(v) => setGrade(v as Grade | null)} allowClear />
      </Field>
      <Field en="Note">
        <Input label="Note" value={note} onChangeText={setNote} placeholder="—" multiline />
      </Field>
      {h.photos.length ? <Thumbs urls={h.photos.map((p) => p.url)} /> : null}
      <PhotoAdd photos={photos} onChange={setPhotos} tips="harvest" label="Harvest photo" en={h.photos.length ? 'Add a photo' : 'Photo'} />
      <Text style={styles.muted}>By {h.enteredByLabel}</Text>
      <Hint text={hint} />
      {error ? <Banner tone="error">{error}</Banner> : null}
      <EditorActions
        onSave={() => void save()}
        onCancel={props.onCancel}
        onDelete={() => {
          void (async () => setError(await props.onDelete()))();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 8 },
  count: { fontSize: 13, color: colors.muted, fontWeight: '400' },
  muted: { fontSize: 13, color: colors.muted },
});
