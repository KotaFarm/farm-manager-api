import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Icon, Surface, Text, TouchableRipple } from 'react-native-paper';
import { ActivityGrid, Stepper, ZoneChips } from '../components/pickers';
import { Banner, Button, Header, Heading, Screen, Tap, TextField, TextLink } from '../components/ui';
import { colors, radius } from '../components/theme';
import { buildPayload, labourHours, lineFrom, sameAsLabel, stepHours, stepWorkers, todayISO, usableLines, workLabel, type LastWork } from '../lib/draft';
import { currentLocation, newClientId, pickPhoto } from '../lib/device';
import { yesterdayISO } from '../lib/harvest';
import { enqueue, type PendingPhoto } from '../lib/outbox';
import { formatDate } from '../lib/records/format';
import { useSession } from '../lib/session';
import { KEYS } from '../lib/storage';
import { useCatalog } from '../lib/useCatalog';
import { useSaved } from '../lib/useSaved';
import type { LineInput } from '../lib/types';

const STEPS = [
  { en: 'What', hi: 'क्या' },
  { en: 'Where', hi: 'कहाँ' },
  { en: 'How long', hi: 'कितना' },
];

const PICK_FIRST = 'Pick the work first · पहले काम चुनें';

/**
 * Record work in 3 short steps: what → where → how long. Tapping a choice
 * moves on by itself; the button at the bottom is always in the same place.
 * "Same as yesterday" repeats the last entry in one tap. Saves on the phone
 * first; sends when online.
 */
export default function AddWorkScreen() {
  const router = useRouter();
  const { session } = useSession();
  const { catalog, error: catalogError, refresh } = useCatalog(session?.token);
  const me = session ? `${session.farm.id}.${session.worker.id}` : null;
  const [last, setLast] = useSaved<LastWork | null>(me && `${KEYS.reads}.lastWork.${me}`, null);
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

  if (!session) return <Redirect href="/login" />;

  const leave = () => (router.canGoBack() ? router.back() : router.replace('/home'));
  const back = () => (step > 0 ? setStep(step - 1) : leave());
  const current = lineFrom({ activityTypeId, zoneId, workerCount: workers, hoursEach: hours });
  const typeName = (id: string) => catalog?.activityTypes.find((t) => t.id === id)?.name ?? 'Work';
  const zoneName = (id?: string) => (id ? catalog?.zones.find((z) => z.id === id)?.name : undefined);
  const repeat = catalog && last ? usableLines(last.lines, catalog) : [];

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

  /** Step 1's button: on to Where, or (with lines already) straight to saving. */
  function next() {
    if (step === 0 && !activityTypeId && lines.length === 0) {
      setHint(PICK_FIRST);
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

  async function addPhoto() {
    const photo = await pickPhoto();
    if (photo) setPhotos([...photos, photo]);
  }

  async function save() {
    const all = current ? [...lines, current] : lines;
    if (all.length === 0 && !note.trim()) {
      setHint(PICK_FIRST);
      return;
    }
    setSaving(true);
    const location = await currentLocation();
    const date = todayISO();
    await enqueue({
      payload: buildPayload({ clientId: newClientId(), date, lines: all, note, location }),
      photos,
      queuedAt: new Date().toISOString(),
      ...(all.length ? { label: workLabel(all, typeName, zoneName) } : {}),
    });
    if (all.length) setLast({ date, lines: all });
    leave();
  }

  return (
    <Screen>
      <Header title="Add Work" subtitle={`काम जोड़ें · ${formatDate(todayISO())}`} onBack={back} />
      {!catalog ? (
        <View style={styles.loading}>
          {catalogError ? (
            <>
              <Banner tone="error">{catalogError}</Banner>
              <Button label="Try again" variant="secondary" onPress={refresh} />
            </>
          ) : (
            <ActivityIndicator color={colors.primary} />
          )}
        </View>
      ) : (
        <>
          <View style={styles.steps} accessibilityLabel={`Step ${step + 1} of 3`}>
            {STEPS.map((s, i) => (
              <View key={s.en} style={[styles.stepPill, i <= step && styles.stepPillOn]}>
                <Text style={[styles.stepText, i <= step && styles.stepTextOn]}>
                  {i + 1}. {s.en}
                </Text>
              </View>
            ))}
          </View>
          <ScrollView contentContainerStyle={styles.body}>
            {lines.length > 0 ? (
              <View style={styles.card}>
                <Heading en="This entry" hi="इस एंट्री में" />
                {lines.map((l, i) => (
                  <View key={i} style={styles.lineRow}>
                    <Icon source="check" size={20} color={colors.primary} />
                    <Text style={styles.lineText}>
                      {[zoneName(l.zoneId), typeName(l.activityTypeId)].filter(Boolean).join(' · ')}
                      {'\n'}
                      <Text style={styles.lineMeta}>
                        {l.workerCount} × {l.hoursEach} h
                      </Text>
                    </Text>
                    <Text style={styles.lineHours}>{labourHours(l)} h</Text>
                    <Tap
                      accessibilityRole="button"
                      accessibilityLabel={`Remove line ${i + 1}`}
                      onPress={() => setLines(lines.filter((_, j) => j !== i))}
                      style={styles.remove}
                    >
                      <Icon source="close" size={20} color={colors.muted} />
                    </Tap>
                  </View>
                ))}
              </View>
            ) : null}

            {step === 0 ? (
              <>
                {repeat.length > 0 && lines.length === 0 ? (
                  <Surface elevation={1} style={styles.same}>
                    <TouchableRipple
                      accessibilityRole="button"
                      testID="same-as-last"
                      onPress={sameAsLast}
                      rippleColor={colors.primaryTint}
                      style={styles.sameInner}
                    >
                      <>
                        <Icon source="history" size={28} color={colors.primary} />
                        <View style={styles.sameText}>
                          <Text style={styles.sameTitle}>{sameAsLabel((last as LastWork).date, todayISO(), yesterdayISO(), formatDate)}</Text>
                          <Text style={styles.sameMeta}>{workLabel(repeat, typeName, zoneName)}</Text>
                        </View>
                        <Icon source="chevron-right" size={24} color={colors.primary} />
                      </>
                    </TouchableRipple>
                  </Surface>
                ) : null}
                <Heading en="What work?" hi="क्या काम किया?" />
                <ActivityGrid types={catalog.activityTypes} selectedId={activityTypeId} onSelect={pickWork} />
                {lines.length === 0 ? <TextLink label="No work today? Just a note · सिर्फ टिप्पणी" onPress={() => go(2)} /> : null}
              </>
            ) : null}

            {step === 1 ? (
              <>
                <Text style={styles.picked}>{typeName(activityTypeId as string)}</Text>
                <Heading en="Where?" hi="कहाँ?" />
                <ZoneChips zones={catalog.zones} selectedId={zoneId} onSelect={pickZone} />
                <Text style={styles.total}>Not in one field? Tap Next.</Text>
              </>
            ) : null}

            {step === 2 ? (
              <>
                {current ? (
                  <>
                    <Text style={styles.picked}>{workLabel([current], typeName, zoneName)}</Text>
                    <Heading en="Who and how long?" hi="कितने लोग, कितने घंटे?" />
                    <View style={styles.steppers}>
                      <Stepper
                        label="Workers · लोग"
                        unitLabel="workers"
                        value={workers}
                        onMinus={() => setWorkers(stepWorkers(workers, -1))}
                        onPlus={() => setWorkers(stepWorkers(workers, 1))}
                      />
                      <Stepper
                        label="Hours each · घंटे"
                        unitLabel="hours"
                        value={hours}
                        onMinus={() => setHours(stepHours(hours, -1))}
                        onPlus={() => setHours(stepHours(hours, 1))}
                      />
                    </View>
                    <Text style={styles.total}>= {labourHours({ workerCount: workers, hoursEach: hours })} labour-hours</Text>
                  </>
                ) : null}

                <Heading en="Photo" hi="फोटो" />
                <View style={styles.photos}>
                  {photos.map((p) => (
                    <Image key={p.uri} source={{ uri: p.uri }} style={styles.thumb} accessibilityLabel="Work photo" />
                  ))}
                  <Tap accessibilityRole="button" onPress={addPhoto} style={styles.photoButton}>
                    <Icon source="camera" size={24} color={colors.primary} />
                    <Text style={styles.photoText}>Take photo</Text>
                  </Tap>
                </View>

                <Heading en="Note" hi="टिप्पणी (optional)" />
                <TextField
                  label="Note · टिप्पणी"
                  accessibilityLabel="Note"
                  multiline
                  placeholder="Anything else to tell the owner?"
                  value={note}
                  onChangeText={setNote}
                />
              </>
            ) : null}
          </ScrollView>

          {hint ? <Banner tone="warn">{hint}</Banner> : null}
          <View style={styles.footer}>
            {step < 2 ? (
              <View style={styles.footerSave}>
                <Button label="Next · आगे" icon="arrow-right" onPress={next} testID="next" />
              </View>
            ) : (
              <>
                <View style={styles.footerButton}>
                  <Button label="+ More work" variant="secondary" onPress={addMore} />
                </View>
                <View style={styles.footerSave}>
                  <Button label="Save · सेव करें" onPress={save} busy={saving} testID="save" />
                </View>
              </>
            )}
          </View>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, padding: 16, gap: 12, justifyContent: 'center' },
  steps: { flexDirection: 'row', gap: 6, paddingHorizontal: 16, paddingTop: 12 },
  stepPill: { flex: 1, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: colors.border, alignItems: 'center' },
  stepPillOn: { backgroundColor: colors.primary },
  stepText: { fontSize: 12, fontWeight: '700', color: colors.muted },
  stepTextOn: { color: colors.onPrimary },
  body: { padding: 16, gap: 12, paddingBottom: 24 },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 8 },
  lineRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.ground, borderRadius: radius.sm, padding: 10 },
  lineText: { flex: 1, fontSize: 14, fontWeight: '600', color: colors.text },
  lineMeta: { fontSize: 13, fontWeight: '400', color: colors.muted },
  lineHours: { fontSize: 15, fontWeight: '700', color: colors.text },
  remove: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  same: { borderRadius: radius.lg, backgroundColor: colors.primaryTint, borderWidth: 2, borderColor: colors.primary },
  sameInner: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.lg },
  sameText: { flex: 1, gap: 2 },
  sameTitle: { fontSize: 16, fontWeight: '800', color: colors.primary },
  sameMeta: { fontSize: 13, color: colors.text },
  picked: { fontSize: 15, fontWeight: '700', color: colors.primary },
  steppers: { flexDirection: 'row', gap: 10 },
  total: { fontSize: 13, color: colors.muted },
  photos: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  thumb: { width: 64, height: 64, borderRadius: radius.sm },
  photoButton: {
    minHeight: 64,
    paddingHorizontal: 16,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  photoText: { fontSize: 14, fontWeight: '600', color: colors.text },
  footer: { flexDirection: 'row', gap: 10, padding: 16, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
  footerButton: { flex: 1 },
  footerSave: { flex: 1.4 },
});
