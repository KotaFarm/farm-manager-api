import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Text } from 'react-native-paper';
import { AreaInput, SetupRow } from '../components/FarmSetup';
import { OfflineLine } from '../components/records';
import { Banner, Button, Header, Heading, Screen, TextField } from '../components/ui';
import { ownerColors as colors } from '../components/theme';
import { useOwner } from '../lib/owner';
import { farmCan } from '../lib/permissions';
import { modeBadge } from '../lib/records/access';
import { parseArea, useFarmSetup } from '../lib/useFarmSetup';
import type { AreaUnit, FarmProfile } from '../lib/types';

/**
 * More → Farm setup → Farm profile (Owners): the farm's name, total area
 * (acres or hectares, also the unit for each zone's size) and where it is,
 * then links to the rest of the farm's definition (zones, infrastructure,
 * work types, documents). Saved straight to the API.
 */
export default function FarmProfileScreen() {
  const router = useRouter();
  const owner = useOwner();
  const data = useFarmSetup();

  if (!owner.ready) return null;
  if (!owner.farm) return <Redirect href="/" />;
  const farm = owner.farm;
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/more'));

  return (
    <Screen mode="owner" tab="menu">
      <Header badge={modeBadge(farm.role)} title="Farm profile" onBack={leave} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {data.error ? <Banner tone="error">{data.error}</Banner> : null}
        {data.offline ? <OfflineLine saved={!!data.profile} onPress={() => void data.refresh()} /> : null}
        {!data.profile ? (
          data.offline ? null : <ActivityIndicator color={colors.primary} />
        ) : (
          <ProfileForm
            key={JSON.stringify(data.profile)}
            profile={data.profile}
            canChange={farmCan(farm, 'setup:write')}
            onSave={async (input) => {
              const error = await data.saveProfile(input);
              // The header and More show the farm's name from the sign-in: keep it in step.
              if (!error && input.name && input.name !== farm.name) await owner.adopt({ ...farm, name: input.name });
              return error;
            }}
          />
        )}
        {data.zones ? (
          <View style={styles.links}>
            <Heading en="This farm" />
            {definitionLinks(data).map((l) => (
              <SetupRow key={l.path} id={`open-${l.path.slice(1)}`} name={l.name} sub={l.sub} active onPress={() => router.push(l.path as never)} />
            ))}
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

/** The parts of the farm's definition, each with a count. */
function definitionLinks(data: ReturnType<typeof useFarmSetup>) {
  const count = (xs: { active: boolean }[] | null, one: string, many: string) => {
    const n = (xs ?? []).filter((x) => x.active).length;
    return n ? `${n} ${n === 1 ? one : many}` : `No ${many} yet`;
  };
  return [
    { path: '/fields', name: 'Zones', sub: count(data.zones, 'zone', 'zones') },
    { path: '/infrastructure', name: 'Infrastructure', sub: count(data.assets, 'item', 'items') },
    { path: '/work-types', name: 'Work types', sub: count(data.types, 'work type', 'work types') },
    { path: '/documents', name: 'Documents', sub: 'Land records, leases, certificates' },
  ];
}

function ProfileForm(props: {
  profile: FarmProfile;
  canChange: boolean;
  onSave: (input: { name: string; area: number | null; areaUnit: AreaUnit; place: string | null; state: string | null }) => Promise<string | null>;
}) {
  const p = props.profile;
  const [name, setName] = useState(p.name);
  const [area, setArea] = useState(p.area == null ? '' : String(p.area));
  const [unit, setUnit] = useState<AreaUnit>(p.areaUnit ?? 'acre');
  const [place, setPlace] = useState(p.place ?? '');
  const [state, setState] = useState(p.state ?? '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const parsed = parseArea(area);

  async function save() {
    setBusy(true);
    const error = await props.onSave({
      name: name.trim(),
      area: parsed as number | null,
      areaUnit: unit,
      place: place.trim() || null,
      state: state.trim() || null,
    });
    setBusy(false);
    setMessage(error ? { tone: 'error', text: error } : { tone: 'info', text: 'Saved.' });
  }

  return (
    <View style={styles.gap}>
      <TextField label="Farm name" accessibilityLabel="Farm name" value={name} onChangeText={setName} maxLength={80} editable={props.canChange} />
      <AreaInput value={area} onChange={setArea} unit={unit} onUnit={setUnit} invalid={parsed === undefined} />
      <TextField label="Village or town, district" accessibilityLabel="Place" placeholder="e.g. Kota" value={place} onChangeText={setPlace} maxLength={120} editable={props.canChange} />
      <TextField label="State" accessibilityLabel="State" placeholder="e.g. Rajasthan" value={state} onChangeText={setState} maxLength={60} editable={props.canChange} />
      <Text style={styles.muted}>{`Short name: ${p.slug} · Time zone: ${p.timezone}`}</Text>
      {message ? <Banner tone={message.tone}>{message.text}</Banner> : null}
      {props.canChange ? (
        <Button label="Save" icon="check" busy={busy} disabled={!name.trim() || parsed === undefined} onPress={() => void save()} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16, paddingBottom: 48 },
  gap: { gap: 12 },
  links: { gap: 8 },
  muted: { fontSize: 14, color: colors.muted },
});
