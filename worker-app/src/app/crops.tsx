import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Icon, Text } from 'react-native-paper';
import { AddFab } from '../components/ownerNav';
import { EditSheet, OfflineLine, SearchBox, Segmented } from '../components/records';
import { Banner, Button, Header, Heading, Screen, Tap, TextField } from '../components/ui';
import { ownerColors as colors, radius } from '../components/theme';
import { useOwner } from '../lib/owner';
import { modeBadge } from '../lib/records/access';
import { farmCan } from '../lib/permissions';
import { useCrops } from '../lib/useCrops';
import type { CropInput, ManagedCrop, StockOverride } from '../lib/types';

/** Stock on the farm's website: worked out from harvests and sales, or set by hand. */
const STOCK = [
  { value: 'auto', en: 'Automatic' },
  { value: 'AVAILABLE', en: 'In stock' },
  { value: 'OUT_OF_STOCK', en: 'Out of stock' },
];

const STOCK_DONE: Record<string, string> = {
  auto: 'shows on the website from harvests and sales again.',
  AVAILABLE: 'shows as in stock on the website.',
  OUT_OF_STOCK: 'shows as out of stock on the website.',
};

/** Show a search box once the list is longer than this. */
const SEARCH_FROM = 10;

/** "Used in 3 records" / "Not used yet". */
function usesLine(c: ManagedCrop): string {
  if (!c.uses) return 'Not used yet';
  return `Used in ${c.uses} record${c.uses === 1 ? '' : 's'}`;
}

/**
 * Team → Crops: the farm's crop list behind every harvest, sale, planting
 * and tree. Owners and Managers (field:write) add a crop, rename it (every
 * record shows the new name, since they point at the crop, not a copy of its
 * name), change its Hindi name (filled in by the server when left empty),
 * description and notes, or remove it: an unused crop is deleted, one
 * with records is hidden from the lists and can be shown again.
 */
export default function CropsScreen() {
  const router = useRouter();
  const owner = useOwner();
  const data = useCrops();
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [find, setFind] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  if (!owner.ready) return null;
  if (!owner.farm) return <Redirect href="/" />;
  const canChange = farmCan(owner.farm, 'field:write');
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/more'));

  const all = data.crops ?? [];
  const q = find.trim().toLowerCase();
  const shown = all.filter((c) => !q || `${c.name} ${c.localName ?? ''}`.toLowerCase().includes(q));
  const active = shown.filter((c) => c.active);
  const hidden = shown.filter((c) => !c.active);

  return (
    <Screen mode="owner" tab="menu" fab={canChange && !adding ? <AddFab label="Crop" onPress={() => setAdding(true)} testID="new-crop" /> : null}>
      <Header badge={modeBadge(owner.farm.role)} title="Crops" onBack={leave} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {data.error ? (
          <View style={styles.gap}>
            <Banner tone="error">{data.error}</Banner>
            <Button label="Try again" icon="refresh" variant="secondary" onPress={data.refresh} />
          </View>
        ) : null}
        {data.offline ? <OfflineLine saved={!!data.crops} onPress={() => void data.refresh()} /> : null}
        {notice ? <Banner tone="info" testID="crop-notice">{notice}</Banner> : null}
        {!data.crops ? (
          data.offline ? null : <ActivityIndicator color={colors.primary} />
        ) : (
          <>
            {all.length > SEARCH_FROM ? <SearchBox value={find} onChangeText={setFind} placeholder="Find a crop" /> : null}
            <CropList title={`Crops (${active.length})`} crops={active} empty={q ? 'No crop matches.' : 'No crops yet. Tap “+ Crop”.'} onOpen={setOpenId} />
            {hidden.length ? (
              <CropList title={`Hidden (${hidden.length})`} note="Not offered when adding entries. Their records keep them." crops={hidden} onOpen={setOpenId} />
            ) : null}
          </>
        )}
      </ScrollView>
      <EditSheet visible={adding} title="Add a crop" onClose={() => setAdding(false)}>
        <CropForm
          saveLabel="Add crop"
          onSave={async (input) => {
            const error = await data.addCrop(input);
            if (!error) {
              setAdding(false);
              setNotice(`${input.name} added.`);
            }
            return error;
          }}
        />
      </EditSheet>
      <CropSheet
        crop={all.find((c) => c.id === openId) ?? null}
        canChange={canChange}
        onUpdate={data.updateCrop}
        onRemove={data.removeCrop}
        onDone={(message) => {
          setOpenId(null);
          setNotice(message);
        }}
        onClose={() => setOpenId(null)}
      />
    </Screen>
  );
}

function CropList(props: { title: string; note?: string; empty?: string; crops: ManagedCrop[]; onOpen: (id: string) => void }) {
  return (
    <View style={styles.list}>
      <Heading en={props.title} />
      {props.note ? <Text style={styles.muted}>{props.note}</Text> : null}
      {props.crops.length === 0 && props.empty ? <Text style={styles.muted}>{props.empty}</Text> : null}
      {props.crops.map((c) => (
        <Tap
          key={c.id}
          accessibilityRole="button"
          accessibilityLabel={`${c.name}, ${usesLine(c)}`}
          testID={`crop-${c.id}`}
          onPress={() => props.onOpen(c.id)}
          style={[styles.slim, !c.active && styles.off]}
        >
          <View style={styles.slimText}>
            <Text style={styles.name}>
              {c.name}
              {c.localName ? <Text style={styles.local}>{`  ${c.localName}`}</Text> : null}
            </Text>
            <Text style={styles.muted}>{usesLine(c)}</Text>
            {c.notes ? (
              <Text style={styles.muted} numberOfLines={1}>
                {c.notes}
              </Text>
            ) : null}
          </View>
          <Icon source="chevron-right" size={22} color={colors.muted} />
        </Tap>
      ))}
    </View>
  );
}

/**
 * Name, Hindi name, description (with its Hindi) and notes. Hindi left
 * empty is filled in by the server from the English (and redone when the
 * English changes and the Hindi was left as it was); typed Hindi is kept.
 * Resolves to an error message, or null when saved.
 */
function CropForm(props: { crop?: ManagedCrop; saveLabel: string; onSave: (input: CropInput) => Promise<string | null> }) {
  const [name, setName] = useState(props.crop?.name ?? '');
  const [localName, setLocalName] = useState(props.crop?.localName ?? '');
  const [description, setDescription] = useState(props.crop?.description ?? '');
  const [localDescription, setLocalDescription] = useState(props.crop?.localDescription ?? '');
  const [notes, setNotes] = useState(props.crop?.notes ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unchanged =
    !!props.crop &&
    name.trim() === props.crop.name &&
    localName.trim() === (props.crop.localName ?? '') &&
    description.trim() === (props.crop.description ?? '') &&
    localDescription.trim() === (props.crop.localDescription ?? '') &&
    notes.trim() === (props.crop.notes ?? '');

  async function save() {
    setBusy(true);
    const message = await props.onSave({
      name: name.trim(),
      localName: localName.trim(),
      description: description.trim(),
      localDescription: localDescription.trim(),
      notes: notes.trim(),
    });
    setError(message);
    setBusy(false);
  }

  return (
    <View style={styles.gap}>
      <TextField label="Name (English)" accessibilityLabel="Crop name" placeholder="e.g. Okra" value={name} onChangeText={setName} maxLength={80} />
      <TextField
        label="Hindi name · हिन्दी नाम"
        accessibilityLabel="Hindi name"
        placeholder="Filled in automatically, or type your own"
        value={localName}
        onChangeText={setLocalName}
        maxLength={80}
      />
      <TextField
        label="Description (optional)"
        accessibilityLabel="Crop description"
        placeholder="e.g. Glossy purple, picked young"
        value={description}
        onChangeText={setDescription}
        maxLength={300}
        multiline
      />
      {description.trim() || localDescription.trim() ? (
        <TextField
          label="Hindi description · हिन्दी विवरण"
          accessibilityLabel="Hindi description"
          placeholder="Filled in automatically, or type your own"
          value={localDescription}
          onChangeText={setLocalDescription}
          maxLength={300}
          multiline
        />
      ) : null}
      <TextField
        label="Notes (optional)"
        accessibilityLabel="Crop notes"
        placeholder="e.g. variety, where the seed came from"
        value={notes}
        onChangeText={setNotes}
        maxLength={2000}
        multiline
      />
      <Text style={styles.muted}>Leave the Hindi empty and it is filled in from the English. Type your own to change it.</Text>
      {error ? <Banner tone="error">{error}</Banner> : null}
      <Button label={props.saveLabel} icon="check" onPress={() => void save()} busy={busy} disabled={!name.trim() || unchanged} />
    </View>
  );
}

function CropSheet(props: {
  crop: ManagedCrop | null;
  canChange: boolean;
  onUpdate: (id: string, input: CropInput) => Promise<string | null>;
  onRemove: (id: string) => Promise<{ error: string | null; removed?: 'deleted' | 'hidden' }>;
  onDone: (message: string) => void;
  onClose: () => void;
}) {
  return (
    <EditSheet visible={!!props.crop} title={props.crop?.name ?? ''} onClose={props.onClose}>
      {props.crop ? <CropDetail key={props.crop.id} {...props} crop={props.crop} /> : null}
    </EditSheet>
  );
}

function CropDetail(props: {
  crop: ManagedCrop;
  canChange: boolean;
  onUpdate: (id: string, input: CropInput) => Promise<string | null>;
  onRemove: (id: string) => Promise<{ error: string | null; removed?: 'deleted' | 'hidden' }>;
  onDone: (message: string) => void;
}) {
  const c = props.crop;
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    const result = await props.onRemove(c.id);
    setBusy(false);
    if (result.error) return setError(result.error);
    props.onDone(result.removed === 'deleted' ? `${c.name} deleted.` : `${c.name} hidden. Its records keep it.`);
  }

  async function setStock(value: string) {
    setBusy(true);
    const stockOverride = value === 'auto' ? null : (value as StockOverride);
    const message = await props.onUpdate(c.id, { stockOverride });
    setBusy(false);
    if (message) return setError(message);
    props.onDone(`${c.name} ${STOCK_DONE[value]}`);
  }

  async function show() {
    setBusy(true);
    const message = await props.onUpdate(c.id, { active: true });
    setBusy(false);
    if (message) return setError(message);
    props.onDone(`${c.name} is back on the lists.`);
  }

  return (
    <View style={styles.gap} testID={`crop-detail-${c.id}`}>
      <Text style={styles.muted}>
        {usesLine(c)}
        {c.active ? '' : ' · hidden'}
      </Text>
      {c.localName ? <Text style={styles.muted}>{`Hindi: ${c.localName}`}</Text> : null}
      {!props.canChange && c.description ? <Text style={styles.notes}>{c.description}</Text> : null}
      {!props.canChange && c.localDescription ? <Text style={styles.notes}>{c.localDescription}</Text> : null}
      {!props.canChange && c.notes ? <Text style={styles.notes}>{c.notes}</Text> : null}
      {!props.canChange ? null : (
        <>
          <CropForm
            crop={c}
            saveLabel="Save changes"
            onSave={async (input) => {
              const message = await props.onUpdate(c.id, input);
              if (!message) props.onDone(input.name === c.name ? `${c.name} saved.` : `Saved. Every record shows “${input.name}”.`);
              return message;
            }}
          />
          <Text style={styles.muted}>A new name shows on every harvest, sale, planting and tree at once.</Text>
          {c.active ? (
            <View style={styles.gap} testID="crop-stock">
              <Heading en="Stock on the website" />
              <Segmented options={STOCK} value={c.stockOverride ?? 'auto'} onChange={(v) => void setStock(v)} />
              <Text style={styles.muted}>{'Automatic: in stock while recent harvests aren’t sold out.'}</Text>
            </View>
          ) : null}
          {error ? <Banner tone="error">{error}</Banner> : null}
          {!c.active ? (
            <Button label="Show again" icon="eye" variant="secondary" busy={busy} onPress={() => void show()} />
          ) : confirming ? (
            <View style={styles.gap}>
              <Banner tone="warn">
                {c.uses
                  ? `${c.name} has records, so it will be hidden, not deleted: it won't be offered for new entries, and old entries keep it. You can show it again.`
                  : `${c.name} isn't used anywhere, so it will be deleted.`}
              </Banner>
              <Button label={c.uses ? 'Yes, hide it' : 'Yes, delete it'} busy={busy} onPress={() => void remove()} />
              <Button label="Cancel" variant="secondary" onPress={() => setConfirming(false)} />
            </View>
          ) : (
            <Button label="Remove crop" icon="trash-can-outline" variant="secondary" onPress={() => setConfirming(true)} />
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16, paddingBottom: 96 }, // room for the + button
  gap: { gap: 10 },
  list: { gap: 8 },
  off: { opacity: 0.7 },
  slim: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 60,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  slimText: { flex: 1, gap: 2 },
  name: { fontSize: 18, fontWeight: '700', color: colors.text },
  local: { fontSize: 16, fontWeight: '400', color: colors.muted },
  muted: { fontSize: 14, color: colors.muted },
  notes: { fontSize: 16, color: colors.text },
});
