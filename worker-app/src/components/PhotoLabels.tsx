import { useState } from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import { Icon, IconButton, Text, TouchableRipple } from 'react-native-paper';
import { cropIcon } from '../lib/cropIcon';
import { cropParts } from '../lib/lang';
import { formatDate, formatDateTime } from '../lib/records/format';
import { useRecords } from '../lib/records/useRecords';
import type { LabelName, PhotoAlbum, PhotoFeedItem, PhotoLabelChange, PhotoLabels, PhotoQuery } from '../lib/types';
import { CropPicker } from './CropPicker';
import { PhotoImage } from './Photos';
import { EditSheet, Field, Muted, PickChips } from './records';
import { ownerColors as c, radius } from './theme';
import { Button } from './ui';

/** Star gold, on dark photos and on white alike. */
const GOLD = '#F5B301';

/** What a tile says: "Okra · 4 kg", "Tree 12 · Guava", else "Palak · Shade net". */
export function tileLabel(p: PhotoFeedItem): string {
  if (p.kind === 'harvest' || p.kind === 'tree') return p.title;
  return [p.crop?.name, p.places?.[0]?.name].filter(Boolean).join(' · ') || (p.where ?? p.title);
}

const cropText = (crop: LabelName) => {
  const name = cropParts(crop.name, crop.localName, true);
  return name.second ? `${name.main} · ${name.second}` : name.main;
};

/** The star on a tile that is in "To show". */
export function StarBadge() {
  return (
    <View style={styles.badge} testID="star-badge">
      <Icon source="star" size={16} color={GOLD} />
    </View>
  );
}

/** Star or unstar the open photo (top left of the viewer). */
export function StarButton(props: { on: boolean; onPress: () => void }) {
  return (
    <IconButton
      icon="star"
      size={30}
      iconColor={props.on ? GOLD : 'rgba(255,255,255,0.6)'}
      accessibilityLabel={props.on ? 'Remove from To show' : 'Add to To show'}
      accessibilityState={{ selected: props.on }}
      onPress={props.onPress}
    />
  );
}

/** One picture per crop with photos, in a row that slides sideways; the crop's own drawing when it has only videos. */
export function CropAlbums(props: { crops: PhotoAlbum[]; onPick: (cropId: string) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityLabel="Crops" contentContainerStyle={styles.albums} style={styles.bleed}>
      {props.crops.map((a) => {
        const name = cropParts(a.name, a.localName, true);
        const icon = cropIcon(a);
        return (
          <TouchableRipple key={a.id} accessibilityRole="button" accessibilityLabel={`${a.name}, ${a.count} photos`} onPress={() => props.onPick(a.id)} borderless style={styles.album}>
            <View>
              {a.cover ? (
                <PhotoImage uri={a.cover} label={a.name} style={styles.cover} />
              ) : (
                <View style={[styles.cover, styles.drawn]}>{icon.image ? <Image source={icon.image} style={styles.drawing} /> : <Text style={styles.emoji}>{icon.text}</Text>}</View>
              )}
              <Text numberOfLines={1} style={styles.albumName}>
                {name.main}
              </Text>
              <Text numberOfLines={1} style={styles.albumSmall}>
                {name.second ? `${name.second} · ${a.count}` : a.count}
              </Text>
            </View>
          </TouchableRipple>
        );
      })}
    </ScrollView>
  );
}

/** "To show": the starred photos, one tap away. */
export function ToShowRow(props: { count: number; covers: string[]; onPress: () => void }) {
  return (
    <TouchableRipple accessibilityRole="button" accessibilityLabel={`To show, ${props.count} photos`} onPress={props.onPress} borderless style={styles.toShow}>
      <>
        <Icon source="star" size={22} color={GOLD} />
        <View style={styles.flex}>
          <Text style={styles.toShowTitle}>{`To show (${props.count})`}</Text>
          <Text style={styles.albumSmall}>Your best photos, one tap</Text>
        </View>
        {props.covers.map((u) => (
          <PhotoImage key={u} uri={u} label="To show" style={styles.mini} />
        ))}
      </>
    </TouchableRipple>
  );
}

function LabelChip(props: { text: string; label: string; onPress: () => void }) {
  return (
    <TouchableRipple accessibilityRole="button" accessibilityLabel={props.label} onPress={props.onPress} borderless style={styles.chip} hitSlop={6}>
      <Text style={styles.chipText}>{props.text}</Text>
    </TouchableRipple>
  );
}

/**
 * Under a full-screen photo: its crop, place and day (tap one for more like
 * it), what was being done and by whom, and "Fix label" for people who may
 * change field records.
 */
export function PhotoFooter(props: {
  photo: PhotoFeedItem;
  canFix: boolean;
  /** Crop ids to offer first when fixing. */
  ranked: string[];
  error: string | null;
  onFind: (q: PhotoQuery) => void;
  onSave: (change: PhotoLabelChange, shown: Partial<PhotoLabels>) => void;
}) {
  const { photo: p, onFind } = props;
  const [fixing, setFixing] = useState(false);
  const where = p.places?.length ? null : p.where;
  const lines = [
    [p.title, where, `by ${p.by}`].filter(Boolean).join(' · '),
    p.takenAt ? `Taken ${formatDateTime(p.takenAt)}` : null,
  ].filter(Boolean);
  return (
    <View style={styles.footer}>
      <View style={styles.chips}>
        {p.crop ? <LabelChip text={cropText(p.crop)} label={`More photos of ${p.crop.name}`} onPress={() => onFind({ cropId: p.crop?.id })} /> : null}
        {p.places?.map((z) => (
          <LabelChip key={z.id} text={z.name} label={`More photos of ${z.name}`} onPress={() => onFind({ zoneId: z.id })} />
        ))}
        <LabelChip text={formatDate(p.date)} label="More photos of this month" onPress={() => onFind({ month: p.date.slice(0, 7) })} />
        {props.canFix ? (
          <TouchableRipple accessibilityRole="button" accessibilityLabel="Fix label" onPress={() => setFixing(true)} borderless style={[styles.chip, styles.fix]} hitSlop={6}>
            <View style={styles.fixRow}>
              <Icon source="pencil" size={14} color="#fff" />
              <Text style={styles.chipText}>Fix label</Text>
            </View>
          </TouchableRipple>
        ) : null}
      </View>
      <Text style={styles.line}>{lines.join('\n')}</Text>
      {p.note ? (
        <Text style={styles.line} numberOfLines={2}>
          {p.note}
        </Text>
      ) : null}
      {props.error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {props.error}
        </Text>
      ) : null}
      {fixing ? <FixLabelSheet key={p.id} photo={p} ranked={props.ranked} onClose={() => setFixing(false)} onSave={props.onSave} /> : null}
    </View>
  );
}

/** "What is in this photo?": pick the crop and the place, no typing. Changes the photo's label only, never the entry. */
export function FixLabelSheet(props: {
  photo: PhotoFeedItem;
  ranked: string[];
  onClose: () => void;
  onSave: (change: PhotoLabelChange, shown: Partial<PhotoLabels>) => void;
}) {
  const { photo: p } = props;
  const { crops, zones } = useRecords().data;
  const place = p.places?.[0]?.id ?? null;
  const [cropId, setCropId] = useState(p.crop?.id ?? null);
  const [zoneId, setZoneId] = useState(place);
  const newCrop = cropId !== (p.crop?.id ?? null);
  const newPlace = zoneId !== place;

  function save() {
    props.onClose();
    if (!newCrop && !newPlace) return;
    const change: PhotoLabelChange = { ...(newCrop ? { cropId } : {}), ...(newPlace ? { zoneId } : {}) };
    // Shown at once; the server's answer replaces it (a crop just added isn't in the list yet).
    const crop = crops.find((x) => x.id === cropId);
    const zone = zones.find((x) => x.id === zoneId);
    const name = (x: { id: string; name: string; localName?: string | null }): LabelName => ({ id: x.id, name: x.name, localName: x.localName ?? null });
    props.onSave(change, {
      ...(newCrop ? { crop: crop ? name(crop) : null, cropBy: 'person' as const } : {}),
      ...(newPlace ? { places: zone ? [name(zone)] : [] } : {}),
    });
  }

  return (
    <EditSheet visible title="What is in this photo?" onClose={props.onClose}>
      {p.cropBy === 'ai' && p.crop ? <Muted>{`Suggested by AI: ${p.crop.name}`}</Muted> : null}
      <Field en="Crop">
        <CropPicker crops={crops} ranked={props.ranked} value={cropId} onChange={setCropId} allowClear />
      </Field>
      <Field en="Place">
        <PickChips label="Place" options={zones.map((z) => ({ value: z.id, en: z.name }))} value={zoneId} onChange={setZoneId} allowClear />
      </Field>
      <Button label="Save" icon="check" onPress={save} testID="save-label" />
    </EditSheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  badge: { position: 'absolute', top: 4, right: 4, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: radius.pill, padding: 3 },
  bleed: { marginHorizontal: -16, flexGrow: 0 },
  albums: { gap: 10, paddingHorizontal: 16 },
  album: { width: 84, borderRadius: radius.sm },
  cover: { width: 84, height: 84, borderRadius: radius.sm },
  drawn: { backgroundColor: c.primaryTint, alignItems: 'center', justifyContent: 'center' },
  drawing: { width: 48, height: 48 },
  emoji: { fontSize: 38 },
  albumName: { fontSize: 14, fontWeight: '700', color: c.text, marginTop: 4 },
  albumSmall: { fontSize: 12, color: c.muted },
  toShow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface },
  toShowTitle: { fontSize: 15, fontWeight: '700', color: c.text },
  mini: { width: 44, height: 44, borderRadius: radius.sm },
  footer: { paddingHorizontal: 16, paddingTop: 10, gap: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  chip: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.18)' },
  chipText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  fix: { backgroundColor: 'transparent', borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)' },
  fixRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  line: { color: '#fff', fontSize: 14, textAlign: 'center' },
  error: { color: '#FFD08A', fontSize: 14, textAlign: 'center' },
});
