import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Chip, Icon, Surface, Text } from 'react-native-paper';
import type { PendingPhoto } from '../lib/outbox';
import { formatDate } from '../lib/records/format';
import { useRecords } from '../lib/records/useRecords';
import type { PlantingChecks } from '../lib/types';
import { FeatureTip } from './FeatureTip';
import { PhotoAdd } from './PhotoAdd';
import { EditSheet, Muted } from './records';
import { ownerColors as c, radius } from './theme';
import { Button, Tap, TextLink } from './ui';

/** Rows shown before "See all". */
export const CHECKS_SHOWN = 3;

type Row =
  | { kind: 'unlogged'; key: string; cropId: string; title: string; sub: string }
  | { kind: 'check'; key: string; id: string; name: string; where: string | null; title: string; sub: string };

/** The rows to show, minus what this phone already answered or added since Today's answer came. */
export function checkRows(checks: PlantingChecks, local: { id: string; crop: { id: string }; status: string | null }[], answered: Set<string>): Row[] {
  const finished = new Set(local.filter((p) => p.status === 'FINISHED').map((p) => p.id));
  const growingCrops = new Set(local.filter((p) => p.status !== 'FINISHED').map((p) => p.crop.id));
  const rows: Row[] = [];
  for (const u of checks.unlogged) {
    if (growingCrops.has(u.crop.id)) continue;
    rows.push({ kind: 'unlogged', key: `u${u.crop.id}`, cropId: u.crop.id, title: u.crop.name, sub: `Harvested ${formatDate(u.lastHarvest)} · not logged` });
  }
  for (const p of checks.check) {
    if (finished.has(p.id) || answered.has(p.id)) continue;
    const title = p.zone ? `${p.crop.name} · ${p.zone.name}` : p.crop.name;
    const sub = p.reason === 'NO_HARVEST' || !p.lastHarvest ? `Sown ${formatDate(p.sowDate)} · no harvest yet` : `Last harvest ${formatDate(p.lastHarvest)}`;
    rows.push({ kind: 'check', key: `c${p.id}`, id: p.id, name: p.crop.name, where: p.zone?.name ?? null, title, sub });
  }
  return rows;
}

/**
 * Today's planting checks (the API decides which; Gagan, Dec 2026), drawn
 * like Tasks: one compact row each, crop on top, why underneath, one small
 * action. "Harvested · not logged" → "Add" opens Add planting with the crop
 * picked. "Still growing?" → "Check" opens a small sheet with an optional
 * photo and Still growing / Finished. Answers go through the records queue,
 * so they work offline. Shown only when there is something to ask.
 */
export function PlantingChecksCard(props: { checks: PlantingChecks }) {
  const router = useRouter();
  const r = useRecords();
  const [answered, setAnswered] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<Extract<Row, { kind: 'check' }> | null>(null);
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const rows = checkRows(props.checks, r.data.plantings, answered);
  if (!rows.length || !r.can.fixEntries) return null;

  const close = () => {
    setOpen(null);
    setPhotos([]);
  };
  function answer(id: string, body: Record<string, unknown>) {
    void r.change({ type: 'update', kind: 'planting', id, body, ...(photos.length ? { photos } : {}) });
    setAnswered((s) => new Set(s).add(id));
    close();
  }

  return (
    <View style={styles.section} testID="planting-checks">
      <View style={styles.head}>
        <Text style={styles.sectionTitle}>Plantings to check</Text>
        {rows.length > CHECKS_SHOWN ? <TextLink label={`See all (${rows.length})`} onPress={() => router.push('/plantings' as never)} /> : null}
      </View>
      <FeatureTip id="2026-12-planting-checks" />
      <Surface elevation={1} style={styles.card}>
        {rows.slice(0, CHECKS_SHOWN).map((row) => {
          const act = row.kind === 'unlogged' ? () => router.push(`/plantings?add=1&crop=${row.cropId}` as never) : () => setOpen(row);
          return (
            <Tap
              key={row.key}
              accessibilityRole="button"
              accessibilityLabel={`${row.title}: ${row.sub}`}
              testID={`planting-check-${row.key}`}
              onPress={act}
              style={styles.row}
            >
              <Icon source="sprout" size={22} color={c.primary} />
              <View style={styles.rowMain}>
                <Text style={styles.title} numberOfLines={1}>
                  {row.title}
                </Text>
                <Text style={styles.sub} numberOfLines={1}>
                  {row.sub}
                </Text>
              </View>
              <Chip
                compact
                mode="outlined"
                icon={row.kind === 'unlogged' ? 'plus' : undefined}
                onPress={act}
                accessibilityLabel={row.kind === 'unlogged' ? `Add ${row.title} planting` : `Check ${row.title}`}
                testID={row.kind === 'unlogged' ? `add-planting-${row.cropId}` : `check-planting-${row.id}`}
                style={styles.chip}
                textStyle={styles.chipText}
              >
                {row.kind === 'unlogged' ? 'Add' : 'Growing?'}
              </Chip>
            </Tap>
          );
        })}
      </Surface>

      <EditSheet visible={open !== null} title={open ? `${open.name}: still growing?` : ''} onClose={close}>
        {open ? (
          <>
            <Muted>{[open.where, open.sub].filter(Boolean).join(' · ')}. A photo is optional.</Muted>
            <PhotoAdd photos={photos} onChange={setPhotos} label={`${open.name} photo`} en="Photo" />
            <View style={styles.answers}>
              <Button label="Still growing" accessibilityLabel={`${open.name} still growing`} onPress={() => answer(open.id, { stillGrowing: true })} />
              <Button variant="secondary" label="Finished" accessibilityLabel={`${open.name} finished`} onPress={() => answer(open.id, { status: 'FINISHED' })} />
            </View>
          </>
        ) : null}
      </EditSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { fontSize: 13, fontWeight: '700', color: c.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  card: { borderRadius: radius.lg, backgroundColor: c.surface, padding: 6, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, minHeight: 48, borderRadius: radius.md },
  rowMain: { flex: 1, gap: 2 },
  title: { fontSize: 15, fontWeight: '700', color: c.text },
  sub: { fontSize: 12, color: c.muted },
  chip: { borderColor: c.primary, minHeight: 36, justifyContent: 'center' },
  chipText: { color: c.primary, fontWeight: '700' },
  answers: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
});
