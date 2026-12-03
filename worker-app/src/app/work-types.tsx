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
import { useFarmSetup } from '../lib/useFarmSetup';
import type { ActivityTypeInput, ManagedActivityType } from '../lib/types';

/**
 * More → Farm setup → Work types (Owners): the kinds of work workers pick
 * on Add work, each with a Hindi name. Hidden, never deleted, so old
 * entries keep them. A new farm starts with the usual ten.
 */
export default function WorkTypesScreen() {
  const router = useRouter();
  const owner = useOwner();
  const data = useFarmSetup();
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!owner.ready) return null;
  if (!owner.farm) return <Redirect href="/" />;
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/more'));
  const all = data.types ?? [];
  const active = all.filter((t) => t.active);
  const hidden = all.filter((t) => !t.active);
  const open = all.find((t) => t.id === openId) ?? null;
  const done = (message: string) => {
    setAdding(false);
    setOpenId(null);
    setNotice(message);
  };
  const row = (t: ManagedActivityType) => (
    <SetupRow key={t.id} id={`type-${t.id}`} name={t.name} sub={t.localName || 'No Hindi name'} active={t.active} onPress={() => setOpenId(t.id)} />
  );

  return (
    <Screen mode="owner" tab="menu" fab={adding ? null : <AddFab label="Work type" onPress={() => setAdding(true)} testID="new-type" />}>
      <Header badge={modeBadge(owner.farm.role)} title="Work types" onBack={leave} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {data.error ? <Banner tone="error">{data.error}</Banner> : null}
        {data.offline ? <OfflineLine saved={!!data.types} onPress={() => void data.refresh()} /> : null}
        {notice ? <Banner tone="info">{notice}</Banner> : null}
        {!data.types ? (
          data.offline ? null : <ActivityIndicator color={colors.primary} />
        ) : (
          <>
            <View style={styles.list}>
              <Heading en={`Work types (${active.length})`} />
              {active.length ? null : <Text style={styles.muted}>No work types yet. Tap “+ Work type”.</Text>}
              {active.map(row)}
            </View>
            {hidden.length ? (
              <View style={styles.list}>
                <Heading en={`Hidden (${hidden.length})`} />
                <Text style={styles.muted}>Not offered on Add work. Old entries keep them.</Text>
                {hidden.map(row)}
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
      <EditSheet visible={adding} title="Add a work type" onClose={() => setAdding(false)}>
        <TypeForm
          saveLabel="Add work type"
          onSave={async (input) => {
            const error = await data.addType(input);
            if (!error) done(`${input.name} added.`);
            return error;
          }}
        />
      </EditSheet>
      <EditSheet visible={!!open} title={open?.name ?? ''} onClose={() => setOpenId(null)}>
        {open ? (
          <View style={styles.gap}>
            <TypeForm
              key={open.id}
              type={open}
              saveLabel="Save"
              onSave={async (input) => {
                const error = await data.updateType(open.id, input);
                if (!error) done('Saved.');
                return error;
              }}
            />
            <Button
              label={open.active ? 'Hide work type' : 'Show again'}
              icon={open.active ? 'trash-can-outline' : 'eye'}
              variant="secondary"
              onPress={async () => {
                const error = await data.updateType(open.id, { active: !open.active });
                done(error ?? (open.active ? `${open.name} hidden. Old entries keep it.` : `${open.name} is back on Add work.`));
              }}
            />
          </View>
        ) : null}
      </EditSheet>
    </Screen>
  );
}

/** English + Hindi name. Resolves to an error message, or null when saved. */
function TypeForm(props: { type?: ManagedActivityType; saveLabel: string; onSave: (input: ActivityTypeInput & { name: string }) => Promise<string | null> }) {
  const [name, setName] = useState(props.type?.name ?? '');
  const [localName, setLocalName] = useState(props.type?.localName ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(await props.onSave({ name: name.trim(), localName: localName.trim() }));
    setBusy(false);
  }

  return (
    <View style={styles.gap}>
      <TextField label="Name (English)" accessibilityLabel="Work type name" placeholder="e.g. Mulching" value={name} onChangeText={setName} maxLength={60} />
      <TextField label="Hindi name (optional) · हिन्दी नाम" accessibilityLabel="Hindi name" placeholder="e.g. मल्चिंग" value={localName} onChangeText={setLocalName} maxLength={60} />
      {error ? <Banner tone="error">{error}</Banner> : null}
      <Button label={props.saveLabel} icon="check" busy={busy} disabled={!name.trim()} onPress={() => void save()} />
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16, paddingBottom: 96 }, // room for the + button
  gap: { gap: 10 },
  list: { gap: 8 },
  muted: { fontSize: 14, color: colors.muted },
});
