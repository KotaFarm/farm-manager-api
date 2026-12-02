import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Icon, Text } from 'react-native-paper';
import { PhotoImage } from '../components/Photos';
import { ZoneChips } from '../components/pickers';
import { TOUCH, ownerColors as c, radius } from '../components/theme';
import { Banner, Button, Header, Heading, Screen, Tap, TextField } from '../components/ui';
import { todayISO } from '../lib/draft';
import { pickFromGallery, pickPhoto } from '../lib/device';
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

  async function addPhoto(gallery = false) {
    const picked = gallery ? await pickFromGallery() : [await pickPhoto()].filter((x) => x !== null);
    if (picked.length) {
      setPhotos((xs) => [...xs, ...picked]);
      setProblem(null);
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
        <View style={styles.photos}>
          {photos.map((p, i) => (
            <View key={p.uri}>
              <PhotoImage uri={p.uri} style={styles.thumb} label={`Photo ${i + 1}`} />
              <Tap accessibilityRole="button" accessibilityLabel={`Remove photo ${i + 1}`} onPress={() => void removePhoto(p.uri)} style={styles.remove}>
                <Icon source="close" size={18} color={c.onPrimary} />
              </Tap>
            </View>
          ))}
          <Tap accessibilityRole="button" accessibilityLabel="Take photo" testID="take-photo" onPress={() => void addPhoto()} style={styles.add}>
            <Icon source="camera-plus" size={32} color={c.primary} />
            <Text style={styles.addText}>Take photo</Text>
          </Tap>
          <Tap accessibilityRole="button" accessibilityLabel="From gallery" testID="from-gallery" onPress={() => void addPhoto(true)} style={styles.add}>
            <Icon source="image" size={32} color={c.primary} />
            <Text style={styles.addText}>From gallery</Text>
          </Tap>
        </View>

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
  photos: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  thumb: { width: 96, height: 96, borderRadius: radius.sm },
  remove: { position: 'absolute', top: -8, right: -8, width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' },
  add: { width: 96, height: 96, borderRadius: radius.sm, borderWidth: 2, borderStyle: 'dashed', borderColor: c.primary, alignItems: 'center', justifyContent: 'center', gap: 4 },
  addText: { fontSize: 13, fontWeight: '700', color: c.primary, textAlign: 'center' },
  footer: { padding: 16, borderTopWidth: 1, borderTopColor: c.border, backgroundColor: c.surface },
});
