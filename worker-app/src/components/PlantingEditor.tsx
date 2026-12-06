import { useState } from 'react';
import { View } from 'react-native';
import { METHODS, STATUSES } from '../lib/records/labels';
import { plantingBody, plantingForm, plantingProblem, type PlantingForm } from '../lib/records/forms';
import type { PendingPhoto } from '../lib/outbox';
import type { Body } from '../lib/records/ops';
import type { Crop, PlantingView, Zone } from '../lib/types';
import { CropPicker } from './CropPicker';
import { PhotoAdd } from './PhotoAdd';
import { AuditText, Chips, PickChips, DateField, EditorActions, Field, Hint, Input, Thumbs, recordStyles as rs } from './records';

/** Planting editor, opened in place: crop, field, date, how, how many. */
export function PlantingEditor(props: {
  planting?: PlantingView;
  crops: Crop[];
  zones: Zone[];
  /** Most-planted crop ids first. */
  topCrops?: string[];
  /** A new planting with this crop already picked. */
  cropId?: string;
  /** The form's fields, and any photos added (a new planting, or a change such as Finished). */
  onSave: (body: Body, photos: PendingPhoto[]) => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [f, setF] = useState<PlantingForm>(() => {
    const f = plantingForm(props.planting);
    return !props.planting && props.cropId ? { ...f, cropId: props.cropId } : f;
  });
  const [hint, setHint] = useState<string | null>(null);
  const set = (patch: Partial<PlantingForm>) => setF((x) => ({ ...x, ...patch }));

  function save() {
    const problem = plantingProblem(f);
    setHint(problem);
    if (!problem) props.onSave(plantingBody(f), photos);
  }

  return (
    <View style={rs.editor}>
      <Field en="Crop" hi="फसल">
        <CropPicker crops={props.crops} ranked={props.topCrops} value={f.cropId} onChange={(cropId) => set({ cropId })} />
      </Field>
      <Field en="Field" hi="खेत">
        <PickChips label="Field" options={props.zones.map((z) => ({ value: z.id, en: z.name }))} value={f.zoneId} onChange={(zoneId) => set({ zoneId })} allowClear />
      </Field>
      <Field en="Sown / planted on" hi="बुवाई की तारीख">
        <DateField value={f.date} onChange={(date) => set({ date })} />
      </Field>
      <Field en="How" hi="तरीका">
        <Chips label="Method" options={METHODS} value={f.method} onChange={(m) => set({ method: m as PlantingForm['method'] })} allowClear />
      </Field>
      <View style={rs.row2}>
        <View style={rs.flex}>
          <Field en="Plants" hi="पौधे">
            <Input label="Number of plants" value={f.saplings} onChangeText={(saplings) => set({ saplings })} keyboardType="number-pad" placeholder="—" />
          </Field>
        </View>
        <View style={rs.flex}>
          <Field en="Seed" hi="बीज">
            <Input label="Seed in grams" value={f.seedGrams} onChangeText={(seedGrams) => set({ seedGrams })} keyboardType="decimal-pad" suffix="g" placeholder="—" />
          </Field>
        </View>
      </View>
      {props.planting ? (
        <Field en="Status" hi="स्थिति">
          <Chips label="Status" options={STATUSES} value={f.status ?? 'GROWING'} onChange={(s) => set({ status: s as PlantingForm['status'] })} />
        </Field>
      ) : null}
      <Field en="Note" hi="नोट">
        <Input label="Note" value={f.note} onChangeText={(note) => set({ note })} placeholder="—" multiline />
      </Field>
      {props.planting ? <Thumbs urls={props.planting.photos.map((p) => p.url)} /> : null}
      {/* Optional (Gagan, Dec 2026): a photo with every planting and every change to it. */}
      <PhotoAdd photos={photos} onChange={setPhotos} label="Planting photo" en={props.planting ? 'Add a photo' : 'Photo'} />
      <Hint text={hint} />
      {props.planting ? <AuditText row={props.planting} /> : null}
      <EditorActions onSave={save} onCancel={props.onCancel} onDelete={props.onDelete} />
    </View>
  );
}

/**
 * Mark a planting finished or growing again, with an optional photo of
 * the bed (Gagan, Dec 2026: a photo option at every status change).
 */
export function StatusChange(props: { planting: PlantingView; to: 'FINISHED' | 'GROWING'; onConfirm: (photos: PendingPhoto[]) => void; onCancel: () => void }) {
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const finished = props.to === 'FINISHED';
  return (
    <View style={rs.editor}>
      <PhotoAdd photos={photos} onChange={setPhotos} label="Planting photo" en="Add a photo (optional)" />
      <EditorActions saveLabel={finished ? 'Mark finished' : 'Mark growing'} onSave={() => props.onConfirm(photos)} onCancel={props.onCancel} />
    </View>
  );
}
