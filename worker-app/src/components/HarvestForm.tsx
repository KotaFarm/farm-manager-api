import { PhotoImage } from './Photos';
import { bi, biParts } from '../lib/lang';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Icon, Text, TextInput } from 'react-native-paper';
import { rememberCropPick, searchCrops, suggestCrops, type CropUse } from '../lib/cropSuggest';
import { pickFromGallery, pickPhoto } from '../lib/device';
import { todayISO } from '../lib/draft';
import { GRADES, KG_STEPS, addKg, harvestProblem, parseKg, yesterdayISO } from '../lib/harvest';
import type { PendingPhoto } from '../lib/outbox';
import type { Crop, Grade } from '../lib/types';
import { TOUCH, radius, usePalette, type Palette } from './theme';
import { Banner, Button, Heading, Tap, TextField } from './ui';
import { NewCropLink, withAdded } from './NewCrop';
import { KEYS } from '../lib/storage';
import { useSaved } from '../lib/useSaved';

/** Show the crop search box from this many crops on. */
export const SEARCH_FROM = 10;

/** What the form hands back when the worker taps Save. */
export interface HarvestDraft {
  date: string;
  cropId: string;
  kg: number;
  grade: Grade | null;
  note: string;
  photos: PendingPhoto[];
}

/**
 * Add Harvest: crop tiles → weight → grade (optional) → photo → note.
 * Used by workers (saved to the outbox) and owners (sent straight away).
 * The crop step offers "Recent" crops first (`suggestCrops`: the farm's
 * recent harvests in `history` plus picks saved on this phone under
 * `scope`, all offline) and a search box when the list is long.
 */
export function HarvestForm(props: {
  crops: Crop[];
  onSave: (draft: HarvestDraft) => Promise<string | null>;
  /** Whose picks to remember on this phone (farm id for owners, worker id for workers). */
  scope?: string;
  /** Recent harvests already on the phone (owner's saved list). */
  history?: CropUse[];
}) {
  const p = usePalette();
  const s = makeStyles(p);
  const [date, setDate] = useState(todayISO());
  const [cropId, setCropId] = useState<string | null>(null);
  const [kgText, setKgText] = useState('');
  const [grade, setGrade] = useState<Grade | null>(null);
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [note, setNote] = useState('');
  const [hint, setHint] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Trees (Neem, Sheesham…) are planted and tracked, not harvested.
  const [added, setAdded] = useState<Crop[]>([]);
  const crops = withAdded(props.crops, added).filter((c) => c.category !== 'TREE');
  const [query, setQuery] = useState('');
  const [picks] = useSaved<CropUse[]>(props.scope ? `${KEYS.reads}.cropPicks.${props.scope}` : null, []);
  // A few dozen uses at most: cheap enough to work out on every render.
  const recentIds = suggestCrops([...picks, ...(props.history ?? [])], new Set(crops.map((c) => c.id)));
  const searching = query.trim() !== '';
  const recent = searching ? [] : recentIds.map((id) => crops.find((c) => c.id === id) as Crop);
  const shown = searching ? searchCrops(crops, query) : crops.filter((c) => !recentIds.includes(c.id));
  const kg = parseKg(kgText);
  const today = todayISO();
  const yesterday = yesterdayISO();

  function tile(c: Crop) {
    const on = c.id === cropId;
    return (
      <Tap
        key={c.id}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        accessibilityLabel={c.name}
        onPress={() => setCropId(c.id)}
        style={[s.tile, on && s.tileOn]}
      >
        <Text numberOfLines={1} style={[s.tileEn, on && s.textOn]}>
          {biParts(c.name, c.localName ?? undefined).main}
        </Text>
        {biParts(c.name, c.localName ?? undefined).second ? (
          <Text numberOfLines={1} style={s.tileHi}>
            {c.localName}
          </Text>
        ) : null}
      </Tap>
    );
  }

  async function addPhoto(gallery = false) {
    const picked = gallery ? await pickFromGallery() : [await pickPhoto()].filter((x) => x !== null);
    if (picked.length) setPhotos([...photos, ...picked]);
  }

  async function save() {
    const problem = harvestProblem({ cropId, kg });
    setHint(problem);
    if (problem) return;
    setSaving(true);
    const error = await props.onSave({ date, cropId: cropId as string, kg: kg as number, grade, note, photos });
    setSaving(false);
    if (!error && props.scope) void rememberCropPick(props.scope, { cropId: cropId as string, date });
    setHint(error);
  }

  return (
    <>
      <ScrollView contentContainerStyle={s.body}>
        <Heading en="Which crop?" hi="कौन सी फसल?" />
        {crops.length >= SEARCH_FROM ? (
          <TextField
            label={bi('Search crop', 'फसल खोजें')}
            accessibilityLabel="Search crop"
            value={query}
            onChangeText={setQuery}
            autoCorrect={false}
            right={searching ? <TextInput.Icon icon="close" accessibilityLabel="Clear search" onPress={() => setQuery('')} /> : undefined}
          />
        ) : null}
        {recent.length ? (
          <>
            <Text style={s.label}>{bi('Recent', 'हाल की')}</Text>
            <View style={s.grid} testID="recent-crops">
              {recent.map(tile)}
            </View>
            {shown.length ? <Text style={s.label}>{bi('All crops', 'सभी फसलें')}</Text> : null}
          </>
        ) : null}
        <View style={s.grid}>
          {shown.map(tile)}
          {crops.length === 0 ? <Text style={s.muted}>No crops yet. Ask the owner to add them.</Text> : null}
          {searching && shown.length === 0 ? <Text style={s.muted}>{bi('No crop matches', 'कोई फसल नहीं मिली')}</Text> : null}
        </View>
        <NewCropLink
          onAdded={(crop) => {
            setQuery('');
            setAdded((xs) => [...xs, crop]);
            setCropId(crop.id);
          }}
        />

        <Heading en="Weight (kg)" hi="वज़न (किलो)" />
        <View style={s.weightRow}>
          <TextField
            label={bi('Weight', 'वज़न')}
            big
            style={s.weightInput}
            accessibilityLabel="Weight in kg"
            keyboardType="decimal-pad"
            placeholder="0"
            value={kgText}
            onChangeText={setKgText}
          />
          <Text style={s.unit}>kg</Text>
        </View>
        <View style={s.chips}>
          {KG_STEPS.map((step) => (
            <Tap
              key={step}
              accessibilityRole="button"
              accessibilityLabel={`Add ${step} kg`}
              onPress={() => setKgText(String(addKg(kg ?? 0, step)))}
              style={s.chip}
            >
              <Text style={s.chipText}>+{step}</Text>
            </Tap>
          ))}
          <Tap accessibilityRole="button" accessibilityLabel="Clear weight" onPress={() => setKgText('')} style={s.chip}>
            <Text style={s.chipText}>Clear</Text>
          </Tap>
        </View>

        <Heading en="Grade" hi="गुणवत्ता (optional)" />
        <View style={s.row}>
          {GRADES.map((g) => {
            const on = g.value === grade;
            return (
              <Tap
                key={g.value}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`Grade ${g.en}`}
                onPress={() => setGrade(on ? null : g.value)}
                style={[s.option, on && s.tileOn]}
              >
                <Text style={[s.optionEn, on && s.textOn]}>{biParts(g.en, g.hi).main}</Text>
                {biParts(g.en, g.hi).second ? <Text style={s.tileHi}>{g.hi}</Text> : null}
              </Tap>
            );
          })}
        </View>

        <Heading en="When?" hi="कब?" />
        <View style={s.row}>
          {[
            { value: today, en: 'Today', hi: 'आज' },
            { value: yesterday, en: 'Yesterday', hi: 'कल' },
          ].map((d) => {
            const on = d.value === date;
            return (
              <Tap
                key={d.en}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={d.en}
                onPress={() => setDate(d.value)}
                style={[s.option, on && s.tileOn]}
              >
                <Text style={[s.optionEn, on && s.textOn]}>
                  {bi(d.en, d.hi)}
                </Text>
                <Text style={s.tileHi}>{d.value}</Text>
              </Tap>
            );
          })}
        </View>

        <Heading en="Photo" hi="फोटो" />
        <View style={s.photos}>
          {photos.map((ph) => (
            <PhotoImage key={ph.uri} uri={ph.uri} style={s.thumb} label="Harvest photo" />
          ))}
          <Tap accessibilityRole="button" accessibilityLabel="Take photo" onPress={() => void addPhoto()} style={s.photoButton}>
            <Icon source="camera" size={24} color={p.primary} />
            <Text style={s.photoText}>Take photo</Text>
          </Tap>
          <Tap accessibilityRole="button" accessibilityLabel="From gallery" onPress={() => void addPhoto(true)} style={s.photoButton}>
            <Icon source="image" size={24} color={p.primary} />
            <Text style={s.photoText}>{bi('From gallery', 'गैलरी से')}</Text>
          </Tap>
        </View>

        <Heading en="Note" hi="टिप्पणी (optional)" />
        <TextField
          label={bi('Note', 'टिप्पणी')}
          accessibilityLabel="Note"
          multiline
          placeholder="e.g. some pods over-mature"
          value={note}
          onChangeText={setNote}
        />
      </ScrollView>

      {hint ? <Banner tone="warn">{hint}</Banner> : null}
      <View style={s.footer}>
        <Button label={bi('Save', 'सेव करें')} onPress={save} busy={saving} testID="save-harvest" />
      </View>
    </>
  );
}

function makeStyles(p: Palette) {
  const box = { backgroundColor: p.surface, borderColor: p.border, borderWidth: 2, borderRadius: radius.md };
  return StyleSheet.create({
    body: { padding: 16, gap: 12, paddingBottom: 24 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    tile: { ...box, width: '31.8%', minHeight: 64, alignItems: 'center', justifyContent: 'center', padding: 4 },
    tileOn: { backgroundColor: p.primaryTint, borderColor: p.primary },
    tileEn: { fontSize: 14, fontWeight: '600', color: p.text },
    tileHi: { fontSize: 12, color: p.muted },
    textOn: { color: p.primary },
    muted: { fontSize: 14, color: p.muted },
    label: { fontSize: 13, fontWeight: '600', color: p.muted },
    weightRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    weightInput: { flex: 1 },
    unit: { fontSize: 20, fontWeight: '700', color: p.muted },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { ...box, minHeight: TOUCH, minWidth: 56, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
    chipText: { fontSize: 16, fontWeight: '700', color: p.primary },
    row: { flexDirection: 'row', gap: 8 },
    option: { ...box, flex: 1, minHeight: 60, alignItems: 'center', justifyContent: 'center', padding: 4 },
    optionEn: { fontSize: 15, fontWeight: '700', color: p.text },
    photos: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    thumb: { width: 64, height: 64, borderRadius: radius.sm },
    photoButton: { ...box, borderWidth: 1, minHeight: 64, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 8 },
    photoText: { fontSize: 14, fontWeight: '600', color: p.text },
    footer: { padding: 16, backgroundColor: p.surface, borderTopWidth: 1, borderTopColor: p.border },
  });
}
