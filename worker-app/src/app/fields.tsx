import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Text } from 'react-native-paper';
import { AddFab } from '../components/ownerNav';
import { EditSheet, OfflineLine } from '../components/records';
import { SetupRow } from '../components/FarmSetup';
import { Banner, Button, Header, Heading, Screen, TextField } from '../components/ui';
import { ownerColors as colors } from '../components/theme';
import { useOwner } from '../lib/owner';
import { modeBadge } from '../lib/records/access';
import { areaText, parseArea, useFarmSetup } from '../lib/useFarmSetup';
import type { ManagedZone, ZoneInput } from '../lib/types';

/**
 * More → Farm setup → Fields (Owners): the named parts of the farm that
 * work, plantings and trees are logged against, each with an optional size
 * in the farm's unit. Fields are hidden, never deleted, so old entries keep them.
 */
export default function FieldsScreen() {
  const router = useRouter();
  const owner = useOwner();
  const data = useFarmSetup();
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!owner.ready) return null;
  if (!owner.farm) return <Redirect href="/" />;
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/more'));
  const unit = data.profile?.areaUnit ?? 'acre';
  const all = data.zones ?? [];
  const active = all.filter((z) => z.active);
  const hidden = all.filter((z) => !z.active);
  const open = all.find((z) => z.id === openId) ?? null;
  const done = (message: string) => {
    setAdding(false);
    setOpenId(null);
    setNotice(message);
  };
  const row = (z: ManagedZone) => (
    <SetupRow key={z.id} id={`field-${z.id}`} name={z.name} sub={areaText(z.area, unit) || 'No size yet'} active={z.active} onPress={() => setOpenId(z.id)} />
  );

  return (
    <Screen mode="owner" tab="menu" fab={adding ? null : <AddFab label="Field" onPress={() => setAdding(true)} testID="new-field" />}>
      <Header badge={modeBadge(owner.farm.role)} title="Fields" onBack={leave} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {data.error ? <Banner tone="error">{data.error}</Banner> : null}
        {data.offline ? <OfflineLine saved={!!data.zones} onPress={() => void data.refresh()} /> : null}
        {notice ? <Banner tone="info">{notice}</Banner> : null}
        {!data.zones ? (
          data.offline ? null : <ActivityIndicator color={colors.primary} />
        ) : (
          <>
            <View style={styles.list}>
              <Heading en={`Fields (${active.length})`} />
              {active.length ? null : <Text style={styles.muted}>No fields yet. Tap “+ Field”.</Text>}
              {active.map(row)}
            </View>
            {hidden.length ? (
              <View style={styles.list}>
                <Heading en={`Hidden (${hidden.length})`} />
                <Text style={styles.muted}>Not offered when adding entries. Old entries keep them.</Text>
                {hidden.map(row)}
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
      <EditSheet visible={adding} title="Add a field" onClose={() => setAdding(false)}>
        <FieldForm
          unit={unit}
          saveLabel="Add field"
          onSave={async (input) => {
            const error = await data.addZone(input);
            if (!error) done(`${input.name} added.`);
            return error;
          }}
        />
      </EditSheet>
      <EditSheet visible={!!open} title={open?.name ?? ''} onClose={() => setOpenId(null)}>
        {open ? (
          <View style={styles.gap}>
            <FieldForm
              key={open.id}
              field={open}
              unit={unit}
              saveLabel="Save"
              onSave={async (input) => {
                const error = await data.updateZone(open.id, input);
                if (!error) done('Saved.');
                return error;
              }}
            />
            <Button
              label={open.active ? 'Hide field' : 'Show again'}
              icon={open.active ? 'trash-can-outline' : 'eye'}
              variant="secondary"
              onPress={async () => {
                const error = await data.updateZone(open.id, { active: !open.active });
                done(error ?? (open.active ? `${open.name} hidden. Old entries keep it.` : `${open.name} is back on the lists.`));
              }}
            />
          </View>
        ) : null}
      </EditSheet>
    </Screen>
  );
}

/** Name + size. Resolves to an error message, or null when saved. */
function FieldForm(props: { field?: ManagedZone; unit: string; saveLabel: string; onSave: (input: ZoneInput & { name: string }) => Promise<string | null> }) {
  const [name, setName] = useState(props.field?.name ?? '');
  const [area, setArea] = useState(props.field?.area == null ? '' : String(props.field.area));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const parsed = parseArea(area);

  async function save() {
    setBusy(true);
    setError(await props.onSave({ name: name.trim(), area: parsed as number | null }));
    setBusy(false);
  }

  return (
    <View style={styles.gap}>
      <TextField label="Field name" accessibilityLabel="Field name" placeholder="e.g. Okra Field" value={name} onChangeText={setName} maxLength={80} />
      <TextField
        label={`Size in ${props.unit === 'hectare' ? 'hectares' : 'acres'} (optional)`}
        accessibilityLabel="Field size"
        keyboardType="decimal-pad"
        value={area}
        onChangeText={setArea}
        maxLength={12}
      />
      {parsed === undefined ? <Text style={styles.bad}>Type the size as a number, e.g. 1.5</Text> : null}
      {error ? <Banner tone="error">{error}</Banner> : null}
      <Button label={props.saveLabel} icon="check" busy={busy} disabled={!name.trim() || parsed === undefined} onPress={() => void save()} />
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16, paddingBottom: 96 }, // room for the + button
  gap: { gap: 10 },
  list: { gap: 8 },
  muted: { fontSize: 14, color: colors.muted },
  bad: { fontSize: 14, color: colors.errorText },
});
