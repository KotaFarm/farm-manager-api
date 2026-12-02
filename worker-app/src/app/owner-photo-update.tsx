import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { PhotoAdd } from '../components/PhotoAdd';
import { ZoneChips } from '../components/pickers';
import { ownerColors as c } from '../components/theme';
import { Banner, Button, Header, Heading, Screen, TextField } from '../components/ui';
import { todayISO } from '../lib/draft';
import { forgetPhotos, type PendingPhoto } from '../lib/outbox';
import { useOwner } from '../lib/owner';
import { modeBadge } from '../lib/records/access';
import { useOwnerWork } from '../lib/useOwnerWork';

/**
 * Owner / Manager: "+ Add" → Photo update. Like the worker's photo update:
 * photos (at least one), the field if you like, a note. Saved on the phone
 * first and sent through the owner outbox as a work entry with photos and no
 * lines; the field goes with each photo as its caption, so the photo feed
 * shows where it was taken.
 */
export default function OwnerPhotoUpdateScreen() {
  const router = useRouter();
  const owner = useOwner();
  const data = useOwnerWork();
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [zoneId, setZoneId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Wait for the saved sign-in before deciding (a reload lands here directly).
  if (!owner.ready) return null;
  if (!owner.farm) return <Redirect href="/" />;
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/photos'));
  const zones = data.catalog?.zones ?? [];

  async function cancel() {
    await forgetPhotos(photos);
    leave();
  }

  async function send() {
    if (!photos.length) {
      setProblem('Take at least one photo');
      return;
    }
    setSaving(true);
    const zone = zones.find((z) => z.id === zoneId)?.name;
    const error = await data.add(
      { lines: [], note, photos: zone ? photos.map((p) => ({ ...p, caption: zone })) : photos, label: zone ? `Photo update · ${zone}` : 'Photo update' },
      todayISO(),
      null,
    );
    setSaving(false);
    if (error) setProblem(error);
    else leave();
  }

  return (
    <Screen mode="owner">
      <Header badge={modeBadge(owner.farm.role)} title="Photo update" onBack={() => void cancel()} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Heading en="Photos" />
        <PhotoAdd photos={photos} onChange={(xs) => { setPhotos(xs); setProblem(null); }} en="Take photo" />

        {zones.length ? (
          <>
            <Heading en="Which field? (optional)" />
            <ZoneChips zones={zones} selectedId={zoneId} onSelect={setZoneId} />
          </>
        ) : null}

        <Heading en="Note (optional)" />
        <TextField label="Note" accessibilityLabel="Note" multiline placeholder="e.g. Soil is dry near the gate" value={note} onChangeText={setNote} />
      </ScrollView>
      {problem ? <Banner tone="warn">{problem}</Banner> : null}
      <View style={styles.footer}>
        <Button label="Send" icon="cloud-upload-outline" onPress={() => void send()} busy={saving} testID="send-photo-update" />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 12 },
  footer: { padding: 16, borderTopWidth: 1, borderTopColor: c.border, backgroundColor: c.surface },
});
