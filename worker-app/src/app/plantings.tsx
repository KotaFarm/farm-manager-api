import { Redirect, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { PlantingEditor, StatusChange } from '../components/PlantingEditor';
import { pullToRefresh, Chips, Details, EditSheet, GroupCard, Muted, RecordCard, SearchBox, SyncBar, recordStyles as rs, useSavedNotice } from '../components/records';
import { ownerColors as c, radius } from '../components/theme';
import { AddMenu, SectionTabs, SyncDot, OwnerScroll } from '../components/ownerNav';
import { Button, Header, Screen } from '../components/ui';
import { useOwner } from '../lib/owner';
import { fieldSections } from '../lib/ownerNav';
import { formatDate, formatKg } from '../lib/records/format';
import { compact, diff, plantingForm, plantingBody } from '../lib/records/forms';
import { localId } from '../lib/records/ops';
import { METHODS, STATUSES, label } from '../lib/records/labels';
import { canSeePlantings, modeBadge } from '../lib/records/access';
import { mostUsed } from '../lib/records/summary';
import { useRecords } from '../lib/records/useRecords';
import type { PendingPhoto } from '../lib/outbox';
import type { PlantingView } from '../lib/types';

type Filter = 'GROWING' | 'FINISHED' | 'ALL';
const isGrowing = (p: PlantingView) => p.status !== 'FINISHED';

/**
 * Plantings by crop, in list order (Gagan, Dec 2026: three Brinjal cards in a
 * row read as one list): the heading names the crop and how many plantings,
 * the note adds up the plants.
 */
export function byCrop(rows: PlantingView[]): { key: string; title: string; note: string | null; rows: PlantingView[] }[] {
  const groups = new Map<string, PlantingView[]>();
  for (const p of rows) groups.set(p.crop.id, [...(groups.get(p.crop.id) ?? []), p]);
  return [...groups.entries()].map(([key, ps]) => {
    const plants = ps.reduce((sum, p) => sum + (p.saplings ?? 0), 0);
    return {
      key,
      title: ps.length > 1 ? `${ps[0].crop.name} · ${ps.length} plantings` : ps[0].crop.name,
      note: plants ? `${plants} plants` : null,
      rows: ps,
    };
  });
}

/** A row under its crop: "Vatika · 7 Dec" (the field, else "No field"). */
export function plantingTitle(p: PlantingView): string {
  return `${p.zone?.name ?? 'No field'} · ${formatDate(p.sowDate)}`;
}

/** "35 plants · 20 g seed · Transplant": the row's second line (the field is in its title). */
export function plantingRowLine(p: PlantingView): string | null {
  const seed = seedAmount(p.seedKg);
  return [p.saplings ? `${p.saplings} plants` : null, seed && `${seed} seed`, label(METHODS, p.method)].filter(Boolean).join(' · ') || null;
}

/** "Vegetable Beds · 35 plants · 20 g seed · Transplant". */
export function plantingLine(p: PlantingView): string {
  const seed = seedAmount(p.seedKg);
  return [p.zone?.name, p.saplings ? `${p.saplings} plants` : null, seed && `${seed} seed`, label(METHODS, p.method)].filter(Boolean).join(' · ');
}

/** Seed used: "20 g" under a kilogram, else "1.5 kg"; null when not recorded. */
function seedAmount(kg: number | null): string | null {
  if (!kg) return null;
  return kg < 1 ? `${Math.round(kg * 1000)} g` : formatKg(kg);
}

/**
 * Field → Plantings: what was sown where, one card per crop; tap one to see
 * it (photos first), edit with the sheet's pencil, "Mark finished" there
 * marks it finished (a photo can go with it), Undo after each change. The
 * row's Growing / Finished is a plain label (Gagan, Dec 2026: it looked like
 * a button). `?add=1` opens the new-planting form, `&crop=<id>` with that crop
 * picked (Today's "harvested, no planting logged" check).
 */
export default function PlantingsScreen() {
  const owner = useOwner();
  const r = useRecords();
  // "?add=1" opens the new-planting form at once.
  const { add, crop } = useLocalSearchParams<{ add?: string; crop?: string }>();
  const [filter, setFilter] = useState<Filter>('GROWING');
  const [find, setFind] = useState('');
  const [open, setOpenId] = useState<string | null>(add && r.can.plantings ? 'new' : null);
  // A reload or link lands here before the saved sign-in is read: open the form once the role allows it.
  const [addSeen, setAddSeen] = useState(!!add && r.can.plantings);
  if (add && r.can.plantings && !addSeen) {
    setAddSeen(true);
    setOpenId((id) => id ?? 'new');
  }
  // A planting opens read only; the pencil turns this on.
  const [editing, setEditing] = useState(false);
  const setOpen = (id: string | null) => {
    setOpenId(id);
    setEditing(false);
  };
  const { notify, notice } = useSavedNotice();
  // The planting whose status is being changed: a small sheet offers a photo first.
  const [statusOf, setStatusOf] = useState<string | null>(null);

  const { plantings, crops, zones } = r.data;
  const growing = plantings.filter(isGrowing).length;
  const topCrops = useMemo(() => mostUsed(plantings, (p) => p.crop.id), [plantings]);
  const shown = useMemo(() => {
    const q = find.trim().toLowerCase();
    return plantings.filter(
      (p) =>
        (filter === 'ALL' || (filter === 'GROWING') === isGrowing(p)) &&
        (!q || `${p.crop.name} ${p.crop.localName ?? ''} ${p.zone?.name ?? ''}`.toLowerCase().includes(q)),
    );
  }, [plantings, filter, find]);

  // Wait for the saved sign-in before deciding (a reload lands here directly).
  if (!owner.ready) return null;
  if (!owner.farm) return <Redirect href="/" />;
  if (!canSeePlantings(owner.farm)) return <Redirect href="/owner" />;

  function save(p: PlantingView | undefined, body: Record<string, unknown>, photos: PendingPhoto[]) {
    const withPhotos = photos.length ? { photos } : {};
    if (p) {
      const before = plantingBody(plantingForm(p));
      const changed = diff(before, body);
      if (Object.keys(changed).length || photos.length) {
        void r.change({ type: 'update', kind: 'planting', id: p.id, body: changed, ...withPhotos });
        notify('Planting saved', () => void r.change({ type: 'update', kind: 'planting', id: p.id, body: diff(body, before) }));
      }
    } else {
      const { status: _s, ...rest } = body;
      const clientId = r.newClientId();
      void r.change({ type: 'create', kind: 'planting', clientId, body: compact(rest), ...withPhotos });
      notify('Planting added', () => {
        const id = r.latest().data.plantings.find((x) => x.clientId === clientId)?.id ?? localId(clientId);
        void r.change({ type: 'delete', kind: 'planting', id });
      });
    }
    setOpen(null);
  }

  function remove(p: PlantingView) {
    void r.change({ type: 'delete', kind: 'planting', id: p.id });
    setOpen(null);
    const { status: _s, ...rest } = plantingBody(plantingForm(p));
    notify('Planting deleted', () => void r.change({ type: 'create', kind: 'planting', clientId: r.newClientId(), body: compact(rest) }));
  }

  /** Mark it finished (or growing again), with any photo taken on the sheet. */
  function changeStatus(p: PlantingView, photos: PendingPhoto[]) {
    setStatusOf(null);
    const status = isGrowing(p) ? 'FINISHED' : 'GROWING';
    void r.change({ type: 'update', kind: 'planting', id: p.id, body: { status }, ...(photos.length ? { photos } : {}) });
    notify(`${p.crop.name} marked ${status === 'FINISHED' ? 'finished' : 'growing'}`, () =>
      void r.change({ type: 'update', kind: 'planting', id: p.id, body: { status: p.status } }),
    );
  }

  const openPlanting = plantings.find((p) => p.id === open);
  const statusPlanting = plantings.find((p) => p.id === statusOf);

  return (
    <Screen
      mode="owner"
      tab="field"
      fab={open === 'new' ? null : <AddMenu here={{ planting: () => setOpen('new') }} />}
    >
      <Header badge={modeBadge(owner.farm.role)} title="Field" right={<SyncDot syncing={r.syncing} waiting={r.waiting} refused={r.ops.filter((o) => o.stuck).length} online={r.online} syncedAt={r.syncedAt} onPress={() => void r.refresh()} />} />
      <OwnerScroll testID="records-scroll" contentContainerStyle={rs.body} keyboardShouldPersistTaps="handled" refreshControl={pullToRefresh(() => void r.refresh())}>
        <SectionTabs sections={fieldSections(owner.farm)} current="plantings" />
        <SyncBar syncing={r.syncing} waiting={r.waiting} refused={r.ops.filter((o) => o.stuck).length} online={r.online} syncedAt={r.syncedAt} onPress={() => void r.refresh()} />
        {r.can.plantings ? null : (
          <Muted>You can look, not add. Adding plantings needs Write on Field (ask the Owner).</Muted>
        )}
        <Chips
          row
          label="Show"
          options={[
            { value: 'GROWING', en: 'Growing', hi: 'बढ़ रही', count: growing },
            { value: 'FINISHED', en: 'Finished', hi: 'खत्म', count: plantings.length - growing },
            { value: 'ALL', en: 'All', count: plantings.length },
          ]}
          value={filter}
          onChange={(v) => v && setFilter(v as Filter)}
        />
        {plantings.length > 6 ? <SearchBox value={find} onChangeText={setFind} placeholder="Find a crop or field" /> : null}
        {r.ready && shown.length === 0 ? <Muted>Nothing here.</Muted> : null}
        {byCrop(shown).map((g) => (
          <GroupCard key={g.key} title={g.title} note={g.note} testID={`crop-${g.key}`}>
            {g.rows.map((p) => (
              <RecordCard
                flat
                key={p.id}
                testID={`planting-${p.id}`}
                title={plantingTitle(p)}
                accessibilityLabel={`${p.crop.name}, ${plantingTitle(p)}`}
                subtitle={plantingRowLine(p)}
                pending={r.pending.has(p.id)}
                error={r.errors.get(p.id)}
                onPress={() => setOpen(p.id)}
                badge={
                  <Text style={[styles.status, isGrowing(p) ? styles.growing : styles.finished]}>{isGrowing(p) ? 'Growing' : 'Finished'}</Text>
                }
              />
            ))}
          </GroupCard>
        ))}
      </OwnerScroll>
      <EditSheet visible={open === 'new' || !!openPlanting} title={openPlanting ? openPlanting.crop.name : 'New planting'} onClose={() => setOpen(null)}
        onEdit={openPlanting && r.can.fixEntries && !editing ? () => setEditing(true) : undefined}
      >
        {openPlanting ? (
          r.can.fixEntries && editing ? (
            <PlantingEditor
              planting={openPlanting}
              crops={crops}
              zones={zones}
              topCrops={topCrops}
              onSave={(b, photos) => save(openPlanting, b, photos)}
              onCancel={() => setEditing(false)}
              onDelete={() => remove(openPlanting)}
            />
          ) : (
            <View style={styles.details}>
              <PlantingDetails planting={openPlanting} />
              {r.can.fixEntries ? (
                <Button
                  label={isGrowing(openPlanting) ? 'Mark finished' : 'Mark growing again'}
                  accessibilityLabel={isGrowing(openPlanting) ? `Mark ${openPlanting.crop.name} finished` : `Mark ${openPlanting.crop.name} growing`}
                  icon={isGrowing(openPlanting) ? 'check-circle-outline' : 'sprout'}
                  variant="secondary"
                  testID="planting-status"
                  onPress={() => {
                    setOpen(null);
                    setStatusOf(openPlanting.id);
                  }}
                />
              ) : null}
            </View>
          )
        ) : (
          <PlantingEditor crops={crops} zones={zones} topCrops={topCrops} cropId={crop} onSave={(b, photos) => save(undefined, b, photos)} onCancel={() => setOpen(null)} />
        )}
      </EditSheet>
      <EditSheet
        visible={!!statusPlanting}
        title={statusPlanting ? `${statusPlanting.crop.name}: ${isGrowing(statusPlanting) ? 'finished?' : 'growing again?'}` : ''}
        onClose={() => setStatusOf(null)}
      >
        {statusPlanting ? (
          <StatusChange
            planting={statusPlanting}
            to={isGrowing(statusPlanting) ? 'FINISHED' : 'GROWING'}
            onConfirm={(photos) => changeStatus(statusPlanting, photos)}
            onCancel={() => setStatusOf(null)}
          />
        ) : null}
      </EditSheet>
      {notice}
    </Screen>
  );
}

/** One planting, read only: photos first, then when, where, how, how many, status, note, who. */
function PlantingDetails({ planting: p }: { planting: PlantingView }) {
  return (
    <Details
      photos={p.photos.map((x) => x.url)}
      rows={[
        ['Sown / planted', formatDate(p.sowDate)],
        ['Field', p.zone?.name],
        ['How', label(METHODS, p.method)],
        ['Plants', p.saplings ? String(p.saplings) : null],
        ['Seed', seedAmount(p.seedKg)],
        ['Status', label(STATUSES, p.status ?? 'GROWING')],
      ]}
      note={p.notes}
      audit={p}
    />
  );
}

const styles = StyleSheet.create({
  status: { fontSize: 12, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.sm, overflow: 'hidden' },
  growing: { color: c.primary, backgroundColor: c.primaryTint },
  finished: { color: c.muted, backgroundColor: c.ground },
  details: { gap: 14 },
});
