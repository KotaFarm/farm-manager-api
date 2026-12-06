import { Redirect, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { AreaInput } from '../components/FarmSetup';
import { Banner, Button, Header, Heading, Screen, TextField } from '../components/ui';
import { ownerColors as colors } from '../components/theme';
import { api } from '../lib/api';
import { introAfterSignIn } from '../lib/intro';
import { NOT_AN_OWNER, useOwner } from '../lib/owner';
import { parseArea, splitNames } from '../lib/useFarmSetup';
import type { AreaUnit } from '../lib/types';

/**
 * Set up a new farm: where a Google sign-in in no farm lands. One screen:
 * name, area and place, then the zones and crops to start with (one per
 * line, both optional, more can be added later). The person becomes the
 * farm's Owner; it starts with the usual work types, then opens Today.
 * Workers who land here by mistake are told how to get in, and "Not now"
 * signs them out. When the server has closed new farms (FARM_SIGNUP=off),
 * only the "how to get in" note is shown.
 */
export default function NewFarmScreen() {
  const router = useRouter();
  const owner = useOwner();
  const [name, setName] = useState('');
  const [area, setArea] = useState('');
  const [unit, setUnit] = useState<AreaUnit>('acre');
  const [place, setPlace] = useState('');
  const [state, setState] = useState('');
  const [fields, setFields] = useState('');
  const [crops, setCrops] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // null while asking; a failed question shows the form (the server still decides).
  const [open, setOpen] = useState<boolean | null>(null);

  useEffect(() => {
    if (!owner.ready || owner.farm) return;
    let live = true;
    (async () => {
      let answer = true;
      try {
        answer = (await api.farmSignup(await owner.token())).open;
      } catch {
        // keep the form
      }
      if (live) setOpen(answer);
    })();
    return () => {
      live = false;
    };
  }, [owner]);

  if (!owner.ready) return null;
  if (owner.farm) return <Redirect href="/owner" />;
  const parsed = parseArea(area);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const farm = await api.createFarm(await owner.token(), {
        name: name.trim(),
        ...(parsed == null ? {} : { area: parsed, areaUnit: unit }),
        place: place.trim() || null,
        state: state.trim() || null,
        fields: splitNames(fields),
        crops: splitNames(crops),
      });
      await Promise.all([owner.adopt(farm), introAfterSignIn('owner')]);
      router.replace('/owner');
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  async function notNow() {
    await owner.signOut();
    router.replace('/');
  }

  if (open !== true) {
    return (
      <Screen mode="owner">
        <Header title="Not part of a farm yet" onBack={() => void notNow()} />
        <View style={styles.body}>
          {open === false ? <Banner tone="info">{CLOSED}</Banner> : <Text style={styles.muted}>Checking…</Text>}
          <Button label="Back to sign in" variant="secondary" onPress={() => void notNow()} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen mode="owner">
      <Header title="Set up your farm" onBack={() => void notNow()} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Banner tone="info">{NOT_AN_OWNER}</Banner>
        <Heading en="Your farm" />
        <TextField label="Farm name" accessibilityLabel="Farm name" placeholder="e.g. Green Acres Farm" value={name} onChangeText={setName} maxLength={80} />
        <AreaInput value={area} onChange={setArea} unit={unit} onUnit={setUnit} invalid={parsed === undefined} />
        <TextField label="Village or town, district (optional)" accessibilityLabel="Place" value={place} onChangeText={setPlace} maxLength={120} />
        <TextField label="State (optional)" accessibilityLabel="State" value={state} onChangeText={setState} maxLength={60} />
        <Heading en="To start with (optional)" />
        <Text style={styles.muted}>One per line. You can add, rename or hide them later under More → Farm setup.</Text>
        <TextField label="Zones" accessibilityLabel="Zones" placeholder={"e.g. Native forest\nFood forest"} value={fields} onChangeText={setFields} multiline />
        <TextField label="Crops" accessibilityLabel="Crops" placeholder={'e.g. Okra\nTomato'} value={crops} onChangeText={setCrops} multiline />
        <Text style={styles.muted}>Usual work types (weeding, irrigation, harvesting…) are added for you. Next, add workers under More → Workers and share the farm code.</Text>
        {error ? <Banner tone="error">{error}</Banner> : null}
        <View style={styles.gap}>
          <Button label="Create my farm" icon="check" busy={busy} disabled={!name.trim() || parsed === undefined} onPress={() => void create()} />
          <Button label="Not now" variant="secondary" onPress={() => void notNow()} />
        </View>
      </ScrollView>
    </Screen>
  );
}

const CLOSED =
  "This Google account isn't part of a farm yet. Workers: ask the owner to add your Gmail, or use your farm code and PIN. Managers and Viewers: ask the farm's Owner to invite this Gmail address.";

const styles = StyleSheet.create({
  body: { padding: 16, gap: 14, paddingBottom: 48 },
  gap: { gap: 10 },
  muted: { fontSize: 14, color: colors.muted },
});
