import { PhotoImage } from './Photos';
import { bi, biParts } from '../lib/lang';
import { useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Icon, Surface, Text, TouchableRipple } from 'react-native-paper';
import { pickFromGallery, pickPhoto } from '../lib/device';
import { labourHours, lineFrom, sameAsLabel, stepHours, stepWorkers, todayISO, usableLines, workLabel, type LastWork } from '../lib/draft';
import { yesterdayISO } from '../lib/harvest';
import type { PendingPhoto } from '../lib/outbox';
import { formatDate } from '../lib/records/format';
import type { ActivityType, LineInput, Zone } from '../lib/types';
import { ActivityGrid, Stepper, ZoneChips } from './pickers';
import { radius, useMode, usePalette } from './theme';
import { Banner, Button, Header, Heading, Tap, TextField, TextLink } from './ui';

export interface WorkDraft {
  lines: LineInput[];
  note: string;
  photos: PendingPhoto[];
  /** "Weeding · Okra Field, Irrigation"; left out for a note alone. */
  label?: string;
}

const STEPS = [
  { en: 'What', hi: 'क्या' },
  { en: 'Where', hi: 'कहाँ' },
  { en: 'How long', hi: 'कितना' },
];

/**
 * Record work in 3 short steps: what → where → how long. Tapping a choice
 * moves on by itself; the button at the bottom is always in the same place.
 * "Same as yesterday" repeats the last entry in one tap. Shared by workers
 * (saved on the phone) and owners (sent straight away, `extra` adds who and
 * which day). `onSave` resolves to an error message, or null when it worked.
 */
export function WorkForm(props: {
  catalog: { activityTypes: ActivityType[]; zones: Zone[] };
  last: LastWork | null;
  title: string;
  subtitle?: string;
  badge?: string;
  /** Shown at the top of the last step (owners: who did it, which day). */
  extra?: ReactNode;
  onLeave: () => void;
  onSave: (draft: WorkDraft) => Promise<string | null>;
}) {
  const p = usePalette();
  const owner = useMode() === 'owner';
  // Workers read English · Hindi; owner screens are English only.
  const t = (en: string, hi: string) => (owner ? en : bi(en, hi));
  const pickFirst = t('Pick the work first', 'पहले काम चुनें');
  const { catalog } = props;
  const [step, setStep] = useState(0);
  const [activityTypeId, setActivityTypeId] = useState<string | null>(null);
  const [zoneId, setZoneId] = useState<string | null>(null);
  const [workers, setWorkers] = useState(1);
  const [hours, setHours] = useState(2);
  const [lines, setLines] = useState<LineInput[]>([]);
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [note, setNote] = useState('');
  const [hint, setHint] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const back = () => (step > 0 ? setStep(step - 1) : props.onLeave());
  const current = lineFrom({ activityTypeId, zoneId, workerCount: workers, hoursEach: hours });
  const typeName = (id: string) => catalog.activityTypes.find((a) => a.id === id)?.name ?? 'Work';
  const zoneName = (id?: string) => (id ? catalog.zones.find((z) => z.id === id)?.name : undefined);
  const repeat = props.last ? usableLines(props.last.lines, catalog) : [];

  function go(next: number) {
    setHint(null);
    setStep(next);
  }

  function pickWork(id: string) {
    setActivityTypeId(id);
    go(1);
  }

  function pickZone(id: string | null) {
    setZoneId(id);
    if (id) go(2);
  }

  /** The bottom button on steps 1 and 2: on to the next step, or (with lines already) straight to saving. */
  function next() {
    if (step === 0 && !activityTypeId && lines.length === 0) {
      setHint(pickFirst);
      return;
    }
    go(step === 0 && !activityTypeId ? 2 : step + 1);
  }

  function sameAsLast() {
    setLines(repeat);
    setActivityTypeId(null);
    setZoneId(null);
    go(2);
  }

  function addMore() {
    if (current) setLines([...lines, current]);
    setActivityTypeId(null);
    setZoneId(null);
    go(0);
  }

  async function addPhoto(gallery = false) {
    const picked = gallery ? await pickFromGallery() : [await pickPhoto()].filter((x) => x !== null);
    if (picked.length) setPhotos([...photos, ...picked]);
  }

  async function save() {
    const all = current ? [...lines, current] : lines;
    if (all.length === 0 && !note.trim()) {
      setHint(pickFirst);
      return;
    }
    setSaving(true);
    const error = await props.onSave({ lines: all, note, photos, ...(all.length ? { label: workLabel(all, typeName, zoneName) } : {}) });
    if (error) {
      setHint(error);
      setSaving(false);
    }
  }

  const same = props.last ? sameAsLabel(props.last.date, todayISO(), yesterdayISO(), formatDate) : null;

  return (
    <>
      <Header title={props.title} subtitle={props.subtitle} badge={props.badge} onBack={back} />
      <View style={styles.steps} accessibilityLabel={`Step ${step + 1} of 3`}>
        {STEPS.map((s, i) => (
          <View key={s.en} style={[styles.stepPill, { backgroundColor: i <= step ? p.primary : p.border }]}>
            <Text style={[styles.stepText, { color: i <= step ? p.onPrimary : p.muted }]}>
              {i + 1}. {owner ? s.en : biParts(s.en, s.hi).main}
            </Text>
          </View>
        ))}
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        {lines.length > 0 ? (
          <View style={[styles.card, { backgroundColor: p.surface, borderColor: p.border }]}>
            <Heading en="This entry" hi="इस एंट्री में" />
            {lines.map((l, i) => (
              <View key={i} style={[styles.lineRow, { backgroundColor: p.ground }]}>
                <Icon source="check" size={20} color={p.primary} />
                <Text style={[styles.lineText, { color: p.text }]}>
                  {[zoneName(l.zoneId), typeName(l.activityTypeId)].filter(Boolean).join(' · ')}
                  {'\n'}
                  <Text style={[styles.lineMeta, { color: p.muted }]}>
                    {l.workerCount} × {l.hoursEach} h
                  </Text>
                </Text>
                <Text style={[styles.lineHours, { color: p.text }]}>{labourHours(l)} h</Text>
                <Tap
                  accessibilityRole="button"
                  accessibilityLabel={`Remove line ${i + 1}`}
                  onPress={() => setLines(lines.filter((_, j) => j !== i))}
                  style={styles.remove}
                >
                  <Icon source="close" size={20} color={p.muted} />
                </Tap>
              </View>
            ))}
          </View>
        ) : null}

        {step === 0 ? (
          <>
            {repeat.length > 0 && lines.length === 0 ? (
              <Surface elevation={1} style={[styles.same, { backgroundColor: p.primaryTint, borderColor: p.primary }]}>
                <TouchableRipple accessibilityRole="button" testID="same-as-last" onPress={sameAsLast} rippleColor={p.primaryTint} style={styles.sameInner}>
                  <>
                    <Icon source="history" size={28} color={p.primary} />
                    <View style={styles.sameText}>
                      <Text style={[styles.sameTitle, { color: p.primary }]}>{t((same as { en: string }).en, (same as { hi: string }).hi)}</Text>
                      <Text style={[styles.sameMeta, { color: p.text }]}>{workLabel(repeat, typeName, zoneName)}</Text>
                    </View>
                    <Icon source="chevron-right" size={24} color={p.primary} />
                  </>
                </TouchableRipple>
              </Surface>
            ) : null}
            <Heading en="What work?" hi="क्या काम किया?" />
            <ActivityGrid types={catalog.activityTypes} selectedId={activityTypeId} onSelect={pickWork} />
            {lines.length === 0 ? <TextLink label={t('No work? Just a note', 'सिर्फ टिप्पणी')} onPress={() => go(2)} /> : null}
          </>
        ) : null}

        {step === 1 ? (
          <>
            <Text style={[styles.picked, { color: p.primary }]}>{typeName(activityTypeId as string)}</Text>
            <Heading en="Where?" hi="कहाँ?" />
            <ZoneChips zones={catalog.zones} selectedId={zoneId} onSelect={pickZone} />
            <Text style={[styles.total, { color: p.muted }]}>Not in one field? Tap Next.</Text>
          </>
        ) : null}

        {step === 2 ? (
          <>
            {props.extra}
            {current ? (
              <>
                <Text style={[styles.picked, { color: p.primary }]}>{workLabel([current], typeName, zoneName)}</Text>
                <Heading en="Who and how long?" hi="कितने लोग, कितने घंटे?" />
                <View style={styles.steppers}>
                  <Stepper
                    label={t('Workers', 'लोग')}
                    unitLabel="workers"
                    value={workers}
                    onMinus={() => setWorkers(stepWorkers(workers, -1))}
                    onPlus={() => setWorkers(stepWorkers(workers, 1))}
                  />
                  <Stepper
                    label={t('Hours each', 'घंटे')}
                    unitLabel="hours"
                    value={hours}
                    onMinus={() => setHours(stepHours(hours, -1))}
                    onPlus={() => setHours(stepHours(hours, 1))}
                  />
                </View>
                <Text style={[styles.total, { color: p.muted }]}>= {labourHours({ workerCount: workers, hoursEach: hours })} labour-hours</Text>
              </>
            ) : null}

            <Heading en="Photo" hi="फोटो" />
            <View style={styles.photos}>
              {photos.map((ph) => (
                <PhotoImage key={ph.uri} uri={ph.uri} style={styles.thumb} label="Work photo" />
              ))}
              <Tap accessibilityRole="button" onPress={() => void addPhoto()} style={[styles.photoButton, { borderColor: p.border, backgroundColor: p.surface }]}>
                <Icon source="camera" size={24} color={p.primary} />
                <Text style={[styles.photoText, { color: p.text }]}>Take photo</Text>
              </Tap>
              <Tap accessibilityRole="button" accessibilityLabel="From gallery" onPress={() => void addPhoto(true)} style={[styles.photoButton, { borderColor: p.border, backgroundColor: p.surface }]}>
                <Icon source="image" size={24} color={p.primary} />
                <Text style={[styles.photoText, { color: p.text }]}>{t('From gallery', 'गैलरी से')}</Text>
              </Tap>
            </View>

            <Heading en="Note" hi="टिप्पणी (optional)" />
            <TextField
              label={t('Note', 'टिप्पणी')}
              accessibilityLabel="Note"
              multiline
              placeholder={owner ? 'Anything to remember?' : 'Anything else to tell the owner?'}
              value={note}
              onChangeText={setNote}
            />
          </>
        ) : null}
      </ScrollView>

      {hint ? <Banner tone="warn">{hint}</Banner> : null}
      <View style={[styles.footer, { backgroundColor: p.surface, borderTopColor: p.border }]}>
        {step < 2 ? (
          <View style={styles.footerSave}>
            <Button label={t('Next', 'आगे')} icon="arrow-right" onPress={next} testID="next" />
          </View>
        ) : (
          <>
            <View style={styles.footerButton}>
              <Button label="+ More work" variant="secondary" onPress={addMore} />
            </View>
            <View style={styles.footerSave}>
              <Button label={t('Save', 'सेव करें')} onPress={save} busy={saving} testID="save" />
            </View>
          </>
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  steps: { flexDirection: 'row', gap: 6, paddingHorizontal: 16, paddingTop: 12 },
  stepPill: { flex: 1, paddingVertical: 6, borderRadius: radius.pill, alignItems: 'center' },
  stepText: { fontSize: 12, fontWeight: '700' },
  body: { padding: 16, gap: 12, paddingBottom: 24 },
  card: { borderRadius: radius.lg, borderWidth: 1, padding: 12, gap: 8 },
  lineRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: radius.sm, padding: 10 },
  lineText: { flex: 1, fontSize: 14, fontWeight: '600' },
  lineMeta: { fontSize: 13, fontWeight: '400' },
  lineHours: { fontSize: 15, fontWeight: '700' },
  remove: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  same: { borderRadius: radius.lg, borderWidth: 2 },
  sameInner: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.lg },
  sameText: { flex: 1, gap: 2 },
  sameTitle: { fontSize: 16, fontWeight: '800' },
  sameMeta: { fontSize: 13 },
  picked: { fontSize: 15, fontWeight: '700' },
  steppers: { flexDirection: 'row', gap: 10 },
  total: { fontSize: 13 },
  photos: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  thumb: { width: 64, height: 64, borderRadius: radius.sm },
  photoButton: { minHeight: 64, paddingHorizontal: 16, borderRadius: radius.md, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  photoText: { fontSize: 14, fontWeight: '600' },
  footer: { flexDirection: 'row', gap: 10, padding: 16, borderTopWidth: 1 },
  footerButton: { flex: 1 },
  footerSave: { flex: 1.4 },
});
