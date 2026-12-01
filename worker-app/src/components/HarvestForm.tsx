import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { pickPhoto } from '../lib/device';
import { todayISO } from '../lib/draft';
import { GRADES, KG_STEPS, addKg, harvestProblem, parseKg, yesterdayISO } from '../lib/harvest';
import type { PendingPhoto } from '../lib/outbox';
import type { Crop, Grade } from '../lib/types';
import { TOUCH, radius, usePalette, type Palette } from './theme';
import { Banner, Button, Heading } from './ui';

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
 */
export function HarvestForm(props: { crops: Crop[]; onSave: (draft: HarvestDraft) => Promise<string | null> }) {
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
  const crops = props.crops.filter((c) => c.category !== 'TREE');
  const kg = parseKg(kgText);
  const today = todayISO();
  const yesterday = yesterdayISO();

  async function addPhoto() {
    const photo = await pickPhoto();
    if (photo) setPhotos([...photos, photo]);
  }

  async function save() {
    const problem = harvestProblem({ cropId, kg });
    setHint(problem);
    if (problem) return;
    setSaving(true);
    const error = await props.onSave({ date, cropId: cropId as string, kg: kg as number, grade, note, photos });
    setSaving(false);
    setHint(error);
  }

  return (
    <>
      <ScrollView contentContainerStyle={s.body}>
        <Heading en="Which crop?" hi="कौन सी फसल?" />
        <View style={s.grid}>
          {crops.map((c) => {
            const on = c.id === cropId;
            return (
              <Pressable
                key={c.id}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={c.name}
                onPress={() => setCropId(c.id)}
                style={[s.tile, on && s.tileOn]}
              >
                <Text numberOfLines={1} style={[s.tileEn, on && s.textOn]}>
                  {c.name}
                </Text>
                {c.localName ? (
                  <Text numberOfLines={1} style={s.tileHi}>
                    {c.localName}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}
          {crops.length === 0 ? <Text style={s.muted}>No crops yet. Ask the owner to add them.</Text> : null}
        </View>

        <Heading en="Weight (kg)" hi="वज़न (किलो)" />
        <View style={s.weightRow}>
          <TextInput
            accessibilityLabel="Weight in kg"
            keyboardType="decimal-pad"
            placeholder="0"
            placeholderTextColor={p.muted}
            value={kgText}
            onChangeText={setKgText}
            style={s.weight}
          />
          <Text style={s.unit}>kg</Text>
        </View>
        <View style={s.chips}>
          {KG_STEPS.map((step) => (
            <Pressable
              key={step}
              accessibilityRole="button"
              accessibilityLabel={`Add ${step} kg`}
              onPress={() => setKgText(String(addKg(kg ?? 0, step)))}
              style={s.chip}
            >
              <Text style={s.chipText}>+{step}</Text>
            </Pressable>
          ))}
          <Pressable accessibilityRole="button" accessibilityLabel="Clear weight" onPress={() => setKgText('')} style={s.chip}>
            <Text style={s.chipText}>Clear</Text>
          </Pressable>
        </View>

        <Heading en="Grade" hi="गुणवत्ता (optional)" />
        <View style={s.row}>
          {GRADES.map((g) => {
            const on = g.value === grade;
            return (
              <Pressable
                key={g.value}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`Grade ${g.en}`}
                onPress={() => setGrade(on ? null : g.value)}
                style={[s.option, on && s.tileOn]}
              >
                <Text style={[s.optionEn, on && s.textOn]}>{g.en}</Text>
                <Text style={s.tileHi}>{g.hi}</Text>
              </Pressable>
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
              <Pressable
                key={d.en}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={d.en}
                onPress={() => setDate(d.value)}
                style={[s.option, on && s.tileOn]}
              >
                <Text style={[s.optionEn, on && s.textOn]}>
                  {d.en} · {d.hi}
                </Text>
                <Text style={s.tileHi}>{d.value}</Text>
              </Pressable>
            );
          })}
        </View>

        <Heading en="Photo" hi="फोटो" />
        <View style={s.photos}>
          {photos.map((ph) => (
            <Image key={ph.uri} source={{ uri: ph.uri }} style={s.thumb} accessibilityLabel="Harvest photo" />
          ))}
          <Pressable accessibilityRole="button" accessibilityLabel="Take photo" onPress={addPhoto} style={s.photoButton}>
            <MaterialCommunityIcons name="camera" size={24} color={p.primary} />
            <Text style={s.photoText}>Take photo</Text>
          </Pressable>
        </View>

        <Heading en="Note" hi="टिप्पणी (optional)" />
        <TextInput
          accessibilityLabel="Note"
          multiline
          placeholder="e.g. some pods over-mature"
          placeholderTextColor={p.muted}
          value={note}
          onChangeText={setNote}
          style={s.note}
        />
      </ScrollView>

      {hint ? <Banner tone="warn">{hint}</Banner> : null}
      <View style={s.footer}>
        <Button label="Save · सेव करें" onPress={save} busy={saving} testID="save-harvest" />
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
    weightRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    weight: { ...box, flex: 1, minHeight: 60, paddingHorizontal: 16, fontSize: 28, fontWeight: '700', color: p.text },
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
    note: {
      ...box,
      borderWidth: 1,
      minHeight: 80,
      padding: 12,
      fontSize: 16, // 16+ stops phone browsers zooming in on focus
      color: p.text,
      textAlignVertical: 'top',
    },
    footer: { padding: 16, backgroundColor: p.surface, borderTopWidth: 1, borderTopColor: p.border },
  });
}
