import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { ActivityGrid, Stepper, ZoneChips } from '../components/pickers';
import { Banner, Button, Header, Heading, Screen } from '../components/ui';
import { colors, radius } from '../components/theme';
import {
  buildPayload,
  labourHours,
  lineFrom,
  stepHours,
  stepWorkers,
  todayISO,
} from '../lib/draft';
import { currentLocation, newClientId, pickPhoto } from '../lib/device';
import { enqueue, type PendingPhoto } from '../lib/outbox';
import { useSession } from '../lib/session';
import { useCatalog } from '../lib/useCatalog';
import type { LineInput } from '../lib/types';

/**
 * Record work: pick what, where, how many people, how long. Add more lines
 * for other work the same day. Saves on the phone first; sends when online.
 */
export default function AddWorkScreen() {
  const router = useRouter();
  const { session } = useSession();
  const { catalog, error: catalogError, refresh } = useCatalog(session?.token);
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
  const current = lineFrom({ activityTypeId, zoneId, workerCount: workers, hoursEach: hours });
  const typeName = (id: string) => catalog?.activityTypes.find((t) => t.id === id)?.name ?? 'Work';
  const zoneName = (id?: string) => (id ? catalog?.zones.find((z) => z.id === id)?.name : undefined);

  function addLine() {
    if (!current) {
      setHint('Pick the work first · पहले काम चुनें');
      return;
    }
    setLines([...lines, current]);
    setActivityTypeId(null);
    setZoneId(null);
    setHint(null);
  }

  async function addPhoto() {
    const photo = await pickPhoto();
    if (photo) setPhotos([...photos, photo]);
  }

  async function save() {
    const all = current ? [...lines, current] : lines;
    if (all.length === 0 && !note.trim()) {
      setHint('Pick the work first · पहले काम चुनें');
      return;
    }
    setSaving(true);
    const location = await currentLocation();
    await enqueue({
      payload: buildPayload({ clientId: newClientId(), date: todayISO(), lines: all, note, location }),
      photos,
      queuedAt: new Date().toISOString(),
    });
    leave();
  }

  return (
    <Screen>
      <Header title="Add Work" subtitle={`काम जोड़ें · ${todayISO()}`} onBack={leave} />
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
          <ScrollView contentContainerStyle={styles.body}>
            {lines.length > 0 ? (
              <View style={styles.card}>
                <Heading en="This entry" hi="इस एंट्री में" />
                {lines.map((l, i) => (
                  <View key={i} style={styles.lineRow}>
                    <MaterialCommunityIcons name="check" size={20} color={colors.primary} />
                    <Text style={styles.lineText}>
                      {[zoneName(l.zoneId), typeName(l.activityTypeId)].filter(Boolean).join(' · ')}
                      {'\n'}
                      <Text style={styles.lineMeta}>
                        {l.workerCount} × {l.hoursEach} h
                      </Text>
                    </Text>
                    <Text style={styles.lineHours}>{labourHours(l)} h</Text>
                  </View>
                ))}
              </View>
            ) : null}

            <Heading en="What work?" hi="क्या काम किया?" />
            <ActivityGrid types={catalog.activityTypes} selectedId={activityTypeId} onSelect={setActivityTypeId} />

            <Heading en="Where?" hi="कहाँ?" />
            <ZoneChips zones={catalog.zones} selectedId={zoneId} onSelect={setZoneId} />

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

            <Heading en="Photo" hi="फोटो" />
            <View style={styles.photos}>
              {photos.map((p) => (
                <Image key={p.uri} source={{ uri: p.uri }} style={styles.thumb} accessibilityLabel="Work photo" />
              ))}
              <Pressable accessibilityRole="button" onPress={addPhoto} style={styles.photoButton}>
                <MaterialCommunityIcons name="camera" size={24} color={colors.primary} />
                <Text style={styles.photoText}>Take photo</Text>
              </Pressable>
            </View>

            <Heading en="Note" hi="टिप्पणी (optional)" />
            <TextInput
              accessibilityLabel="Note"
              multiline
              placeholder="Anything else to tell the owner?"
              placeholderTextColor={colors.muted}
              value={note}
              onChangeText={setNote}
              style={styles.note}
            />
          </ScrollView>

          {hint ? <Banner tone="warn">{hint}</Banner> : null}
          <View style={styles.footer}>
            <View style={styles.footerButton}>
              <Button label="+ Add line" variant="secondary" onPress={addLine} />
            </View>
            <View style={styles.footerSave}>
              <Button label="Save · सेव करें" onPress={save} busy={saving} testID="save" />
            </View>
          </View>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, padding: 16, gap: 12, justifyContent: 'center' },
  body: { padding: 16, gap: 12, paddingBottom: 24 },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 8 },
  lineRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.ground, borderRadius: radius.sm, padding: 10 },
  lineText: { flex: 1, fontSize: 14, fontWeight: '600', color: colors.text },
  lineMeta: { fontSize: 13, fontWeight: '400', color: colors.muted },
  lineHours: { fontSize: 15, fontWeight: '700', color: colors.text },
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
  note: {
    minHeight: 80,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    fontSize: 16, // 16+ stops phone browsers zooming in on focus
    color: colors.text,
    textAlignVertical: 'top',
  },
  footer: { flexDirection: 'row', gap: 10, padding: 16, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
  footerButton: { flex: 1 },
  footerSave: { flex: 1.4 },
});
