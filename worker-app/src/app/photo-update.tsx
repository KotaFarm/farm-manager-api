import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { PhotoAdd } from '../components/PhotoAdd';
import { ZoneChips } from '../components/pickers';
import { colors } from '../components/theme';
import { Banner, Button, Header, Heading, Screen, TextField } from '../components/ui';
import { buildPayload, todayISO } from '../lib/draft';
import { currentLocation, newClientId } from '../lib/device';
import { bi, biParts } from '../lib/lang';
import { enqueue, forgetPhotos, type PendingPhoto } from '../lib/outbox';
import { PREVIEW_ONLY, previewing } from '../lib/preview';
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
  const { ready, session } = useSession();
  const { catalog } = useCatalog(session?.token);
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [zoneId, setZoneId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [hint, setHint] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Wait for the saved login: a reload (web, or Restart after an update) lands here directly.
  if (!ready) return null;
  if (!session) return <Redirect href="/login" />;
  const workerId = session.worker.id;
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/home'));
  const name = biParts('Photo update', 'फोटो भेजें');

  async function cancel() {
    await forgetPhotos(photos);
    leave();
  }

  async function send() {
    if (!photos.length) {
      setHint(bi('Take at least one photo', 'कम से कम एक फोटो लें'));
      return;
    }
    if (previewing()) {
      setHint(PREVIEW_ONLY);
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
        <PhotoAdd photos={photos} onChange={(xs) => { setPhotos(xs); setHint(null); }} en="Take photo" hi="फोटो लें" />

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
  footer: { padding: 16, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
});
