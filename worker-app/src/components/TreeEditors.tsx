import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { pickPhoto } from '../lib/device';
import { todayISO } from '../lib/draft';
import { HEALTH } from '../lib/records/labels';
import { treeBody, treeForm, treeProblem, type TreeForm } from '../lib/records/forms';
import type { Body } from '../lib/records/ops';
import type { PendingPhoto } from '../lib/outbox';
import type { Crop, TreeHealth, TreeView, Zone } from '../lib/types';
import { AuditText, Chips, PickChips, DateField, EditorActions, Field, Hint, Input, recordStyles as rs } from './records';
import { TOUCH, ownerColors as c, radius } from './theme';

/** Tree editor: tag, species, field, tagged date, health, note. */
export function TreeEditor(props: {
  tree?: TreeView;
  trees: TreeView[];
  crops: Crop[];
  zones: Zone[];
  suggestedTag?: string;
  onSave: (body: Body) => void;
  onCancel: () => void;
}) {
  const [f, setF] = useState<TreeForm>(() => ({ ...treeForm(props.tree), ...(props.tree ? {} : { tag: props.suggestedTag ?? '' }) }));
  const [hint, setHint] = useState<string | null>(null);
  const set = (patch: Partial<TreeForm>) => setF((x) => ({ ...x, ...patch }));
  // Tree species first (Neem, Sheesham…), then everything else.
  const treeIds = props.crops.filter((x) => x.category === 'TREE').map((x) => x.id);

  function save() {
    const problem = treeProblem(f, props.trees, props.tree?.id);
    setHint(problem);
    if (!problem) props.onSave(treeBody(f));
  }

  return (
    <View style={rs.editor}>
      <Field en="Tag" hi="टैग">
        <Input label="Tree tag" value={f.tag} onChangeText={(tag) => set({ tag })} placeholder="S-048" big />
      </Field>
      <Field en="Species" hi="किस्म">
        <PickChips label="Species" options={props.crops.map((x) => ({ value: x.id, en: x.name, hi: x.localName }))} ranked={treeIds} value={f.cropId} onChange={(cropId) => set({ cropId })} />
      </Field>
      <Field en="Field" hi="खेत">
        <PickChips label="Field" options={props.zones.map((z) => ({ value: z.id, en: z.name }))} value={f.zoneId} onChange={(zoneId) => set({ zoneId })} allowClear />
      </Field>
      <Field en="Tagged on" hi="टैग की तारीख">
        <DateField value={f.taggedDate} onChange={(taggedDate) => set({ taggedDate })} optional />
      </Field>
      <Field en="Health" hi="सेहत">
        <Chips label="Health" options={HEALTH} value={f.health} onChange={(h) => set({ health: h as TreeHealth | null })} allowClear />
      </Field>
      <Field en="Note" hi="नोट">
        <Input label="Note" value={f.note} onChangeText={(note) => set({ note })} placeholder="—" multiline />
      </Field>
      <Hint text={hint} />
      {props.tree ? <AuditText row={props.tree} /> : null}
      <EditorActions onSave={save} onCancel={props.onCancel} />
    </View>
  );
}

export interface CheckDraft {
  checkDate: string;
  health: TreeHealth | null;
  notes: string;
  photos: PendingPhoto[];
}

/** A look at a tree: date, health now, photos, note. */
export function CheckEditor(props: { health: TreeHealth | null; onSave: (d: CheckDraft) => void; onCancel: () => void }) {
  const [d, setD] = useState<CheckDraft>({ checkDate: todayISO(), health: props.health, notes: '', photos: [] });
  const set = (patch: Partial<CheckDraft>) => setD((x) => ({ ...x, ...patch }));

  async function addPhoto() {
    const photo = await pickPhoto();
    if (photo) setD((x) => ({ ...x, photos: [...x.photos, photo] }));
  }

  return (
    <View style={rs.editor}>
      <Field en="Date" hi="तारीख">
        <DateField value={d.checkDate} onChange={(checkDate) => set({ checkDate })} />
      </Field>
      <Field en="How is it?" hi="कैसा है?">
        <Chips label="Health" options={HEALTH} value={d.health} onChange={(h) => set({ health: h as TreeHealth | null })} allowClear />
      </Field>
      <Field en="Photos" hi="फ़ोटो">
        <View style={styles.photos}>
          {d.photos.map((p) => (
            <Image key={p.uri} source={{ uri: p.uri }} style={styles.photo} accessibilityLabel="New photo" />
          ))}
          <Pressable accessibilityRole="button" accessibilityLabel="Add photo" onPress={addPhoto} style={styles.addPhoto}>
            <MaterialCommunityIcons name="camera-plus" size={26} color={c.primary} />
            <Text style={styles.addPhotoText}>Add</Text>
          </Pressable>
        </View>
      </Field>
      <Field en="Note" hi="नोट">
        <Input label="Check note" value={d.notes} onChangeText={(notes) => set({ notes })} placeholder="e.g. new leaves" multiline />
      </Field>
      <EditorActions saveLabel="Save check · सेव" onSave={() => props.onSave(d)} onCancel={props.onCancel} />
    </View>
  );
}

const styles = StyleSheet.create({
  photos: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  photo: { width: 72, height: 72, borderRadius: radius.sm, backgroundColor: c.ground },
  addPhoto: { width: 72, height: 72, minHeight: TOUCH, borderRadius: radius.sm, borderWidth: 2, borderStyle: 'dashed', borderColor: c.primary, alignItems: 'center', justifyContent: 'center' },
  addPhotoText: { fontSize: 12, fontWeight: '700', color: c.primary },
});
