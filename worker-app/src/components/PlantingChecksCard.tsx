import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon, Surface, Text } from 'react-native-paper';
import type { PendingPhoto } from '../lib/outbox';
import { formatDate } from '../lib/records/format';
import { useRecords } from '../lib/records/useRecords';
import type { PlantingChecks } from '../lib/types';
import { FeatureTip } from './FeatureTip';
import { PhotoAdd } from './PhotoAdd';
import { ownerColors as c, radius } from './theme';
import { Button, TextLink } from './ui';

/** Rows shown before "See plantings". */
export const CHECKS_SHOWN = 3;

type Row =
  | { kind: 'unlogged'; key: string; cropId: string; text: string }
  | { kind: 'check'; key: string; id: string; name: string; text: string };

/** The rows to show, minus what this phone already answered or added since Today's answer came. */
export function checkRows(checks: PlantingChecks, local: { id: string; crop: { id: string }; status: string | null }[], answered: Set<string>): Row[] {
  const finished = new Set(local.filter((p) => p.status === 'FINISHED').map((p) => p.id));
  const growingCrops = new Set(local.filter((p) => p.status !== 'FINISHED').map((p) => p.crop.id));
  const rows: Row[] = [];
  for (const u of checks.unlogged) {
    if (growingCrops.has(u.crop.id)) continue;
    rows.push({ kind: 'unlogged', key: `u${u.crop.id}`, cropId: u.crop.id, text: `${u.crop.name} harvested ${formatDate(u.lastHarvest)}, but no planting is logged.` });
  }
  for (const p of checks.check) {
    if (finished.has(p.id) || answered.has(p.id)) continue;
    const name = p.zone ? `${p.crop.name} (${p.zone.name})` : p.crop.name;
    const why = p.reason === 'NO_HARVEST' || !p.lastHarvest ? `sown ${formatDate(p.sowDate)}, no harvest yet` : `last harvest ${formatDate(p.lastHarvest)}`;
    rows.push({ kind: 'check', key: `c${p.id}`, id: p.id, name: p.crop.name, text: `${name}: ${why}. Still growing?` });
  }
  return rows;
}

/**
 * Today's planting checks (the API decides which; Gagan, Dec 2026):
 * "harvested, but no planting is logged" with one tap to add it (crop
 * already picked), and "still growing?" with Finished / Still growing and
 * an optional photo that goes with the answer.
 * Both answers go through the records queue, so they work offline. Shown
 * only when there is something to ask.
 */
export function PlantingChecksCard(props: { checks: PlantingChecks }) {
  const router = useRouter();
  const r = useRecords();
  const [answered, setAnswered] = useState<Set<string>>(new Set());
  // An optional photo per planting, sent with the answer.
  const [photos, setPhotos] = useState<Record<string, PendingPhoto[]>>({});
  const rows = checkRows(props.checks, r.data.plantings, answered);
  if (!rows.length || !r.can.fixEntries) return null;

  function answer(id: string, body: Record<string, unknown>) {
    const taken = photos[id] ?? [];
    void r.change({ type: 'update', kind: 'planting', id, body, ...(taken.length ? { photos: taken } : {}) });
    setAnswered((s) => new Set(s).add(id));
  }

  return (
    <Surface elevation={1} style={styles.card} testID="planting-checks">
      <View style={styles.head}>
        <Icon source="sprout" size={18} color={c.muted} />
        <Text style={styles.title}>Plantings to check</Text>
      </View>
      <FeatureTip id="2026-12-planting-checks" />
      {rows.slice(0, CHECKS_SHOWN).map((row) => (
        <View key={row.key} style={styles.row} testID={`planting-check-${row.key}`}>
          <Text style={styles.text}>{row.text}</Text>
          <View style={styles.actions}>
            {row.kind === 'unlogged' ? (
              <Button label="Add planting" testID={`add-planting-${row.cropId}`} onPress={() => router.push(`/plantings?add=1&crop=${row.cropId}` as never)} />
            ) : (
              <>
                <PhotoAdd photos={photos[row.id] ?? []} onChange={(p) => setPhotos((x) => ({ ...x, [row.id]: p }))} label={`${row.name} photo`} en="Photo" />
                <Button variant="secondary" label="Finished" accessibilityLabel={`${row.name} finished`} onPress={() => answer(row.id, { status: 'FINISHED' })} />
                <Button label="Still growing" accessibilityLabel={`${row.name} still growing`} onPress={() => answer(row.id, { stillGrowing: true })} />
              </>
            )}
          </View>
        </View>
      ))}
      {rows.length > CHECKS_SHOWN ? <TextLink label={`${rows.length - CHECKS_SHOWN} more · See plantings`} onPress={() => router.push('/plantings' as never)} /> : null}
    </Surface>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, padding: 14, gap: 12, backgroundColor: c.surface },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 13, fontWeight: '700', color: c.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  row: { gap: 8 },
  text: { fontSize: 15, color: c.text },
  actions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
});
