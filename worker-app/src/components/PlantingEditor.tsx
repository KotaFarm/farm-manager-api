import { useState } from 'react';
import { View } from 'react-native';
import { METHODS, STATUSES } from '../lib/records/labels';
import { plantingBody, plantingForm, plantingProblem, type PlantingForm } from '../lib/records/forms';
import type { Body } from '../lib/records/ops';
import type { Crop, PlantingView, Zone } from '../lib/types';
import { NewCropLink, withAdded } from './NewCrop';
import { AuditText, Chips, PickChips, DateField, EditorActions, Field, Hint, Input, Thumbs, recordStyles as rs } from './records';

/** Planting editor, opened in place: crop, field, date, how, how many. */
export function PlantingEditor(props: {
  planting?: PlantingView;
  crops: Crop[];
  zones: Zone[];
  /** Most-planted crop ids first. */
  topCrops?: string[];
  onSave: (body: Body) => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const [f, setF] = useState<PlantingForm>(() => plantingForm(props.planting));
  const [hint, setHint] = useState<string | null>(null);
  const set = (patch: Partial<PlantingForm>) => setF((x) => ({ ...x, ...patch }));
  const [added, setAdded] = useState<Crop[]>([]);
  const crops = withAdded(props.crops, added);

  function save() {
    const problem = plantingProblem(f);
    setHint(problem);
    if (!problem) props.onSave(plantingBody(f));
  }

  return (
    <View style={rs.editor}>
      <Field en="Crop" hi="फसल">
        <PickChips label="Crop" options={crops.map((c) => ({ value: c.id, en: c.name, hi: c.localName }))} ranked={props.topCrops} value={f.cropId} onChange={(cropId) => set({ cropId })} />
        <NewCropLink
          onAdded={(crop) => {
            setAdded((xs) => [...xs, crop]);
            set({ cropId: crop.id });
          }}
        />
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
      <Hint text={hint} />
      {props.planting ? <AuditText row={props.planting} /> : null}
      <EditorActions onSave={save} onCancel={props.onCancel} onDelete={props.onDelete} />
    </View>
  );
}
