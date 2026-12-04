import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Text } from 'react-native-paper';
import { AddFab } from '../components/ownerNav';
import { Chips, EditSheet, OfflineLine, PickChips, Segmented } from '../components/records';
import { SetupRow } from '../components/FarmSetup';
import { Banner, Button, Header, Heading, Screen, TextField } from '../components/ui';
import { ownerColors as colors } from '../components/theme';
import { ASSET_KINDS, IRRIGATION, WATER_SOURCES, assetLine } from '../lib/farmKinds';
import { useOwner } from '../lib/owner';
import { modeBadge } from '../lib/records/access';
import { useFarmSetup } from '../lib/useFarmSetup';
import type { AssetInput, FarmAsset, ManagedZone } from '../lib/types';

const KIND_OPTIONS = Object.entries(ASSET_KINDS).map(([value, en]) => ({ value, en }));
const STATUS = [
  { value: 'yes', en: 'Working' },
  { value: 'no', en: 'Not working' },
];

/**
 * More → Farm setup → Infrastructure (Owners): what is built or installed
 * on the farm (tubewells, tanks, drip lines, shade nets, polyhouses…), the
 * zone each is in, the water source feeding each irrigation system, and
 * whether it is working. Hidden, never deleted.
 */
export default function InfrastructureScreen() {
  const router = useRouter();
  const owner = useOwner();
  const data = useFarmSetup();
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!owner.ready) return null;
  if (!owner.farm) return <Redirect href="/" />;
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/more'));
  const all = data.assets ?? [];
  const active = all.filter((a) => a.active);
  const hidden = all.filter((a) => !a.active);
  const open = all.find((a) => a.id === openId) ?? null;
  const zones = (data.zones ?? []).filter((z) => z.active);
  const done = (message: string) => {
    setAdding(false);
    setOpenId(null);
    setNotice(message);
  };
  const row = (a: FarmAsset) => (
    <SetupRow key={a.id} id={`asset-${a.id}`} name={a.name} sub={assetLine(a)} active={a.active} onPress={() => setOpenId(a.id)} />
  );

  return (
    <Screen mode="owner" tab="menu" fab={adding ? null : <AddFab label="Item" onPress={() => setAdding(true)} testID="new-asset" />}>
      <Header badge={modeBadge(owner.farm.role)} title="Infrastructure" onBack={leave} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {data.error ? <Banner tone="error">{data.error}</Banner> : null}
        {data.offline ? <OfflineLine saved={!!data.assets} onPress={() => void data.refresh()} /> : null}
        {notice ? <Banner tone="info">{notice}</Banner> : null}
        {!data.assets ? (
          data.offline ? null : <ActivityIndicator color={colors.primary} />
        ) : (
          <>
            <View style={styles.list}>
              <Heading en={`Infrastructure (${active.length})`} />
              {active.length ? null : <Text style={styles.muted}>Nothing yet. Tap “+ Item” to add a tubewell, tank, drip line, shade net…</Text>}
              {active.map(row)}
            </View>
            {hidden.length ? (
              <View style={styles.list}>
                <Heading en={`Hidden (${hidden.length})`} />
                {hidden.map(row)}
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
      <EditSheet visible={adding} title="Add infrastructure" onClose={() => setAdding(false)}>
        <AssetForm
          zones={zones}
          assets={active}
          saveLabel="Add"
          onSave={async (input) => {
            const error = await data.addAsset(input);
            if (!error) done(`${input.name} added.`);
            return error;
          }}
        />
      </EditSheet>
      <EditSheet visible={!!open} title={open?.name ?? ''} onClose={() => setOpenId(null)}>
        {open ? (
          <View style={styles.gap}>
            <AssetForm
              key={open.id}
              asset={open}
              zones={zones}
              assets={active}
              saveLabel="Save"
              onSave={async (input) => {
                const error = await data.updateAsset(open.id, input);
                if (!error) done('Saved.');
                return error;
              }}
            />
            <Button
              label={open.active ? 'Hide' : 'Show again'}
              icon={open.active ? 'trash-can-outline' : 'eye'}
              variant="secondary"
              onPress={async () => {
                const error = await data.updateAsset(open.id, { active: !open.active });
                done(error ?? (open.active ? `${open.name} hidden.` : `${open.name} is back on the list.`));
              }}
            />
          </View>
        ) : null}
      </EditSheet>
    </Screen>
  );
}

/** Kind, name, zone, water source (irrigation), working, details. Resolves to an error message, or null when saved. */
function AssetForm(props: {
  asset?: FarmAsset;
  zones: ManagedZone[];
  assets: FarmAsset[];
  saveLabel: string;
  onSave: (input: AssetInput & { name: string }) => Promise<string | null>;
}) {
  const a = props.asset;
  const [kind, setKind] = useState<string | null>(a?.kind ?? null);
  const [name, setName] = useState(a?.name ?? '');
  const [zoneId, setZoneId] = useState<string | null>(a?.zoneId ?? null);
  const [sourceId, setSourceId] = useState<string | null>(a?.sourceId ?? null);
  const [working, setWorking] = useState(a?.working ?? true);
  const [details, setDetails] = useState(a?.details ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const irrigation = !!kind && IRRIGATION.includes(kind);
  const sources = props.assets.filter((x) => WATER_SOURCES.includes(x.kind) && x.id !== a?.id);

  async function save() {
    setBusy(true);
    setError(
      await props.onSave({
        kind: kind as string,
        name: name.trim(),
        zoneId,
        sourceId: irrigation ? sourceId : null,
        working,
        details: details.trim() || null,
      }),
    );
    setBusy(false);
  }

  return (
    <View style={styles.gap}>
      <Text style={styles.label}>What is it?</Text>
      <PickChips label="Kind" options={KIND_OPTIONS} value={kind} onChange={setKind} search={false} />
      <TextField label="Name" accessibilityLabel="Item name" placeholder="e.g. Tubewell 1" value={name} onChangeText={setName} maxLength={80} />
      {props.zones.length ? (
        <>
          <Text style={styles.label}>Zone (optional)</Text>
          <PickChips label="Zone" options={props.zones.map((z) => ({ value: z.id, en: z.name }))} value={zoneId} onChange={setZoneId} allowClear />
        </>
      ) : null}
      {irrigation ? (
        <>
          <Text style={styles.label}>Fed by (water source)</Text>
          {sources.length ? (
            <Chips label="Water source" options={sources.map((x) => ({ value: x.id, en: x.name }))} value={sourceId} onChange={setSourceId} allowClear />
          ) : (
            <Text style={styles.muted}>Add the tubewell, tank or pond first, then pick it here.</Text>
          )}
        </>
      ) : null}
      <Segmented options={STATUS} value={working ? 'yes' : 'no'} onChange={(v) => setWorking(v === 'yes')} />
      <TextField
        label="Details (optional)"
        accessibilityLabel="Details"
        placeholder="e.g. 250 ft deep, 5 HP pump"
        value={details}
        onChangeText={setDetails}
        maxLength={1000}
        multiline
      />
      {error ? <Banner tone="error">{error}</Banner> : null}
      <Button label={props.saveLabel} icon="check" busy={busy} disabled={!kind || !name.trim()} onPress={() => void save()} />
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16, paddingBottom: 96 }, // room for the + button
  gap: { gap: 10 },
  list: { gap: 8 },
  label: { fontSize: 15, fontWeight: '600', color: colors.text },
  muted: { fontSize: 14, color: colors.muted },
});
