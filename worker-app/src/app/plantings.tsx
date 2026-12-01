import { Redirect, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { PlantingEditor } from '../components/PlantingEditor';
import { pullToRefresh, Chips, Muted, ReadOnly, RecordCard, SearchBox, SyncBar, recordStyles as rs } from '../components/records';
import { TOUCH, ownerColors as c, radius } from '../components/theme';
import { AddFab, SectionTabs, SyncDot } from '../components/ownerNav';
import { Header, Screen, Tap } from '../components/ui';
import { fieldSections } from '../lib/ownerNav';
import { useOwner } from '../lib/owner';
import { formatDate, formatKg } from '../lib/records/format';
import { compact, diff, plantingForm, plantingBody } from '../lib/records/forms';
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

/** Owner screen: what was sown where, edit in place, one tap to mark finished. */
export default function PlantingsScreen() {
  const owner = useOwner();
  const r = useRecords();
  // From the Today tab's "+ Add": open the new-planting form at once.
  const { add } = useLocalSearchParams<{ add?: string }>();
  const [filter, setFilter] = useState<Filter>('GROWING');
  const [find, setFind] = useState('');
  const [open, setOpen] = useState<string | null>(add && r.can.plantings ? 'new' : null);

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
      const changed = diff(plantingBody(plantingForm(p)), body);
      if (Object.keys(changed).length) void r.change({ type: 'update', kind: 'planting', id: p.id, body: changed });
    } else {
      const { status: _s, ...rest } = body;
      void r.change({ type: 'create', kind: 'planting', clientId: r.newClientId(), body: compact(rest) });
    }
    setOpen(null);
  }

  return (
    <Screen
      mode="owner"
      tab="field"
      fab={r.can.plantings && open !== 'new' ? <AddFab label="Planting" onPress={() => setOpen('new')} testID="new-planting" /> : null}
    >
      <Header badge={modeBadge(owner.farm.role)} title="Plantings" right={<SyncDot syncing={r.syncing} waiting={r.waiting} refused={r.ops.filter((o) => o.stuck).length} online={r.online} syncedAt={r.syncedAt} onPress={() => void r.refresh()} />} />
      <ScrollView testID="records-scroll" contentContainerStyle={rs.body} keyboardShouldPersistTaps="handled" refreshControl={pullToRefresh(() => void r.refresh())}>
        <SectionTabs sections={fieldSections(owner.farm)} current="plantings" />
        <SyncBar syncing={r.syncing} waiting={r.waiting} refused={r.ops.filter((o) => o.stuck).length} online={r.online} syncedAt={r.syncedAt} onPress={() => void r.refresh()} />
        {r.can.plantings ? (
          open === 'new' ? (
            <RecordCard title="New planting" open>
              <PlantingEditor crops={crops} zones={zones} topCrops={topCrops} onSave={(b) => save(undefined, b)} onCancel={() => setOpen(null)} />
            </RecordCard>
          ) : null
        ) : (
          <Muted>You can look, not add. Adding plantings needs the Plantings permission (ask an Admin).</Muted>
        )}
        <Chips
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
            open={open === p.id}
            onPress={() => setOpen(open === p.id ? null : p.id)}
            badge={
              r.can.fixEntries ? (
                <Tap
                  accessibilityRole="button"
                  accessibilityLabel={isGrowing(p) ? `Mark ${p.crop.name} finished` : `Mark ${p.crop.name} growing`}
                  onPress={() => void r.change({ type: 'update', kind: 'planting', id: p.id, body: { status: isGrowing(p) ? 'FINISHED' : 'GROWING' } })}
                  style={[styles.status, isGrowing(p) ? styles.growing : styles.finished]}
                >
                  <Text style={[styles.statusText, { color: isGrowing(p) ? c.primary : c.muted }]}>{isGrowing(p) ? 'Growing' : 'Finished'}</Text>
                </Tap>
              ) : (
                <Text style={[styles.statusText, { color: c.muted }]}>{isGrowing(p) ? 'Growing' : 'Finished'}</Text>
              )
            }
          >
            {open === p.id ? (
              r.can.fixEntries ? (
                <PlantingEditor
                  planting={p}
                  crops={crops}
                  zones={zones}
                  topCrops={topCrops}
                  onSave={(b) => save(p, b)}
                  onCancel={() => setOpen(null)}
                  onDelete={() => {
                    void r.change({ type: 'delete', kind: 'planting', id: p.id });
                    setOpen(null);
                  }}
                />
              ) : (
                <ReadOnly row={p} />
              )
            ) : null}
          </RecordCard>
        ))}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  status: { minHeight: TOUCH, paddingHorizontal: 12, borderRadius: radius.pill, justifyContent: 'center', borderWidth: 2 },
  growing: { borderColor: c.primary, backgroundColor: c.primaryTint },
  finished: { borderColor: c.border, backgroundColor: c.ground },
  statusText: { fontSize: 13, fontWeight: '800' },
});
