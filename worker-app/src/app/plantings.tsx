import { Redirect, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { PlantingEditor } from '../components/PlantingEditor';
import { pullToRefresh, Chips, EditSheet, Muted, ReadOnly, RecordCard, SearchBox, SyncBar, recordStyles as rs, useSavedNotice } from '../components/records';
import { TOUCH, ownerColors as c, radius } from '../components/theme';
import { AddFab, SectionTabs, SyncDot, OwnerScroll } from '../components/ownerNav';
import { Header, Screen, Tap } from '../components/ui';
import { fieldSections } from '../lib/ownerNav';
import { useOwner } from '../lib/owner';
import { formatDate, formatKg } from '../lib/records/format';
import { compact, diff, plantingForm, plantingBody } from '../lib/records/forms';
import { localId } from '../lib/records/ops';
import { METHODS, label } from '../lib/records/labels';
import { canSeePlantings, modeBadge } from '../lib/records/access';
import { mostUsed } from '../lib/records/summary';
import { useRecords } from '../lib/records/useRecords';
import type { PlantingView } from '../lib/types';

type Filter = 'GROWING' | 'FINISHED' | 'ALL';
const isGrowing = (p: PlantingView) => p.status !== 'FINISHED';

/** "Vegetable Beds · 35 plants · 20 g seed · Transplant". */
export function plantingLine(p: PlantingView): string {
  const seed = p.seedKg ? (p.seedKg < 1 ? `${Math.round(p.seedKg * 1000)} g seed` : `${formatKg(p.seedKg)} seed`) : null;
  return [p.zone?.name, p.saplings ? `${p.saplings} plants` : null, seed, label(METHODS, p.method)].filter(Boolean).join(' · ');
}

/** Owner screen: what was sown where; edit in a sheet from the bottom, one tap to mark finished, Undo after each change. */
export default function PlantingsScreen() {
  const owner = useOwner();
  const r = useRecords();
  // From the Today tab's "+ Add": open the new-planting form at once.
  const { add } = useLocalSearchParams<{ add?: string }>();
  const [filter, setFilter] = useState<Filter>('GROWING');
  const [find, setFind] = useState('');
  const [open, setOpen] = useState<string | null>(add && r.can.plantings ? 'new' : null);
  const { notify, notice } = useSavedNotice();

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

  function save(p: PlantingView | undefined, body: Record<string, unknown>) {
    if (p) {
      const before = plantingBody(plantingForm(p));
      const changed = diff(before, body);
      if (Object.keys(changed).length) {
        void r.change({ type: 'update', kind: 'planting', id: p.id, body: changed });
        notify('Planting saved', () => void r.change({ type: 'update', kind: 'planting', id: p.id, body: diff(body, before) }));
      }
    } else {
      const { status: _s, ...rest } = body;
      const clientId = r.newClientId();
      void r.change({ type: 'create', kind: 'planting', clientId, body: compact(rest) });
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

  function toggleStatus(p: PlantingView) {
    const status = isGrowing(p) ? 'FINISHED' : 'GROWING';
    void r.change({ type: 'update', kind: 'planting', id: p.id, body: { status } });
    notify(`${p.crop.name} marked ${status === 'FINISHED' ? 'finished' : 'growing'}`, () =>
      void r.change({ type: 'update', kind: 'planting', id: p.id, body: { status: p.status } }),
    );
  }

  const openPlanting = plantings.find((p) => p.id === open);

  return (
    <Screen
      mode="owner"
      tab="field"
      fab={r.can.plantings && open !== 'new' ? <AddFab label="Planting" onPress={() => setOpen('new')} testID="new-planting" /> : null}
    >
      <Header badge={modeBadge(owner.farm.role)} title="Plantings" right={<SyncDot syncing={r.syncing} waiting={r.waiting} refused={r.ops.filter((o) => o.stuck).length} online={r.online} syncedAt={r.syncedAt} onPress={() => void r.refresh()} />} />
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
        {shown.map((p) => (
          <RecordCard
            key={p.id}
            title={p.crop.name}
            subtitle={`${formatDate(p.sowDate)}${plantingLine(p) ? ` · ${plantingLine(p)}` : ''}`}
            pending={r.pending.has(p.id)}
            error={r.errors.get(p.id)}
            onPress={() => setOpen(p.id)}
            badge={
              r.can.fixEntries ? (
                <Tap
                  accessibilityRole="button"
                  accessibilityLabel={isGrowing(p) ? `Mark ${p.crop.name} finished` : `Mark ${p.crop.name} growing`}
                  onPress={() => toggleStatus(p)}
                  style={[styles.status, isGrowing(p) ? styles.growing : styles.finished]}
                >
                  <Text style={[styles.statusText, { color: isGrowing(p) ? c.primary : c.muted }]}>{isGrowing(p) ? 'Growing' : 'Finished'}</Text>
                </Tap>
              ) : (
                <Text style={[styles.statusText, { color: c.muted }]}>{isGrowing(p) ? 'Growing' : 'Finished'}</Text>
              )
            }
          />
        ))}
      </OwnerScroll>
      <EditSheet visible={open === 'new' || !!openPlanting} title={openPlanting ? openPlanting.crop.name : 'New planting'} onClose={() => setOpen(null)}>
        {openPlanting ? (
          r.can.fixEntries ? (
            <PlantingEditor
              planting={openPlanting}
              crops={crops}
              zones={zones}
              topCrops={topCrops}
              onSave={(b) => save(openPlanting, b)}
              onCancel={() => setOpen(null)}
              onDelete={() => remove(openPlanting)}
            />
          ) : (
            <ReadOnly row={openPlanting} />
          )
        ) : (
          <PlantingEditor crops={crops} zones={zones} topCrops={topCrops} onSave={(b) => save(undefined, b)} onCancel={() => setOpen(null)} />
        )}
      </EditSheet>
      {notice}
    </Screen>
  );
}

const styles = StyleSheet.create({
  status: { minHeight: TOUCH, paddingHorizontal: 12, borderRadius: radius.pill, justifyContent: 'center', borderWidth: 2 },
  growing: { borderColor: c.primary, backgroundColor: c.primaryTint },
  finished: { borderColor: c.border, backgroundColor: c.ground },
  statusText: { fontSize: 13, fontWeight: '800' },
});
