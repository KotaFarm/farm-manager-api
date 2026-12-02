import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Icon, Text } from 'react-native-paper';
import { PhotoImage } from '../components/Photos';
import { ZoneChips } from '../components/pickers';
import { TOUCH, colors, radius } from '../components/theme';
import { Banner, Button, Header, Heading, Screen, Tap, TextField } from '../components/ui';
import { buildPayload, todayISO } from '../lib/draft';
import { currentLocation, newClientId, pickFromGallery, pickPhoto } from '../lib/device';
import { bi, biParts } from '../lib/lang';
import { enqueue, forgetPhotos, type PendingPhoto } from '../lib/outbox';
import { useSession } from '../lib/session';
import { useCatalog } from '../lib/useCatalog';

/**
 * Worker: send the owner a photo update (soil, a tree, the beds…) in a few
 * taps: take photos, pick the field if you like, add a note, Send. No hours
 * needed. Saved on the phone first (a work entry with photos and no lines),
 * sent when there is signal; the field goes with each photo as its caption.
 */
export default function PhotoUpdateScreen() {
  const router = useRouter();
  const { session } = useSession();
  const { catalog } = useCatalog(session?.token);
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [zoneId, setZoneId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [hint, setHint] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!session) return <Redirect href="/login" />;
  const workerId = session.worker.id;
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/home'));
  const name = biParts('Photo update', 'फोटो भेजें');

  async function addPhoto(gallery = false) {
    const picked = gallery ? await pickFromGallery() : [await pickPhoto()].filter((x) => x !== null);
    if (picked.length) {
      setPhotos((xs) => [...xs, ...picked]);
      setHint(null);
    }
  }

  async function removePhoto(uri: string) {
    const gone = photos.filter((p) => p.uri === uri);
    setPhotos((xs) => xs.filter((p) => p.uri !== uri));
    await forgetPhotos(gone);
  }

  async function cancel() {
    await forgetPhotos(photos);
    leave();
  }

  async function send() {
    if (!photos.length) {
      setHint(bi('Take at least one photo', 'कम से कम एक फोटो लें'));
      return;
    }
    setSaving(true);
    const zone = catalog?.zones.find((z) => z.id === zoneId)?.name;
    const location = await currentLocation();
    await enqueue({
      payload: buildPayload({ clientId: newClientId(), date: todayISO(), lines: [], note, location }),
      photos: zone ? photos.map((p) => ({ ...p, caption: zone })) : photos,
      queuedAt: new Date().toISOString(),
      by: workerId,
      label: zone ? `Photo update · ${zone}` : 'Photo update',
    });
    leave();
  }

  return (
    <Screen>
      <Header title={name.main} subtitle={name.second} onBack={() => void cancel()} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Heading en="Photos" hi="फोटो" />
        <View style={styles.photos}>
          {photos.map((p, i) => (
            <View key={p.uri}>
              <PhotoImage uri={p.uri} style={styles.thumb} label={`Photo ${i + 1}`} />
              <Tap accessibilityRole="button" accessibilityLabel={`Remove photo ${i + 1}`} onPress={() => void removePhoto(p.uri)} style={styles.remove}>
                <Icon source="close" size={18} color={colors.onPrimary} />
              </Tap>
            </View>
          ))}
          <Tap accessibilityRole="button" accessibilityLabel="Take photo" testID="take-photo" onPress={() => void addPhoto()} style={styles.add}>
            <Icon source="camera-plus" size={32} color={colors.primary} />
            <Text style={styles.addText}>{bi('Take photo', 'फोटो लें')}</Text>
          </Tap>
          <Tap accessibilityRole="button" accessibilityLabel="From gallery" testID="from-gallery" onPress={() => void addPhoto(true)} style={styles.add}>
            <Icon source="image" size={32} color={colors.primary} />
            <Text style={styles.addText}>{bi('From gallery', 'गैलरी से')}</Text>
          </Tap>
        </View>

        {catalog?.zones.length ? (
          <>
            <Heading en="Which field? (optional)" hi="कौन सा खेत? (ज़रूरी नहीं)" />
            <ZoneChips zones={catalog.zones} selectedId={zoneId} onSelect={setZoneId} />
          </>
        ) : null}

        <Heading en="Note (optional)" hi="टिप्पणी (ज़रूरी नहीं)" />
        <TextField label={bi('Note', 'टिप्पणी')} accessibilityLabel="Note" multiline placeholder="e.g. Soil is dry near the gate" value={note} onChangeText={setNote} />
      </ScrollView>
      {hint ? <Banner tone="warn">{hint}</Banner> : null}
      <View style={styles.footer}>
        <Button label={bi('Send', 'भेजें')} icon="cloud-upload-outline" onPress={() => void send()} busy={saving} testID="send-photo-update" />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 12 },
  photos: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  thumb: { width: 96, height: 96, borderRadius: radius.sm },
  remove: { position: 'absolute', top: -8, right: -8, width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' },
  add: { width: 96, height: 96, borderRadius: radius.sm, borderWidth: 2, borderStyle: 'dashed', borderColor: colors.primary, alignItems: 'center', justifyContent: 'center', gap: 4 },
  addText: { fontSize: 13, fontWeight: '700', color: colors.primary, textAlign: 'center' },
  footer: { padding: 16, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
});
