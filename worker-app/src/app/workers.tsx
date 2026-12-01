import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Banner, Button, CheckBox, Header, Heading, Screen } from '../components/ui';
import { ownerColors as colors, radius } from '../components/theme';
import { useOwner } from '../lib/owner';
import { EMPLOYEE_PERMISSIONS, PERMISSION_LABELS, PRESETS, farmCan } from '../lib/permissions';
import { useWorkers, validPin } from '../lib/useWorkers';
import type { ManagedWorker, Permission, WorkerPatch } from '../lib/types';

/** Owner screen: the farm code, adding workers, resetting PINs. Needs staff.manage (Admins by default). */
export default function WorkersScreen() {
  const router = useRouter();
  const owner = useOwner();
  const data = useWorkers();

  if (!owner.farm) return <Redirect href="/" />;
  const isAdmin = owner.farm.role === 'admin';

  const leave = () => (router.canGoBack() ? router.back() : router.replace('/owner'));

  return (
    <Screen mode="owner">
      <Header
        badge={isAdmin ? 'Owner mode · मालिक' : 'Manager mode · मैनेजर'}
        title="Workers · कर्मचारी"
        farm={owner.farm.name}
        onBack={leave}
      />
      <ScrollView contentContainerStyle={styles.body}>
        {data.error ? (
          <View style={styles.gap}>
            <Banner tone="error">{data.error}</Banner>
            <Button label="Try again" icon="refresh" variant="secondary" onPress={data.refresh} />
          </View>
        ) : null}
        <FarmCode code={data.joinCode?.code ?? null} loaded={!!data.joinCode} canChange={farmCan(owner.farm, 'farmCode.reset')} onNew={data.newJoinCode} />
        <AddWorker onAdd={data.addWorker} />
        <WorkerList workers={data.workers} onUpdate={data.updateWorker} />
      </ScrollView>
    </Screen>
  );
}

function FarmCode(props: {
  code: string | null;
  loaded: boolean;
  canChange: boolean;
  onNew: () => Promise<string | null>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function makeNew() {
    setBusy(true);
    setError(await props.onNew());
    setBusy(false);
    setConfirming(false);
  }

  return (
    <View style={styles.card}>
      <Heading en="Farm code" hi="फ़ार्म कोड" />
      {props.code ? (
        <Text testID="farm-code" selectable style={styles.code}>
          {props.code}
        </Text>
      ) : (
        <Text style={styles.muted}>{props.loaded ? 'No farm code to show yet.' : 'Loading…'}</Text>
      )}
      <Text style={styles.muted}>Workers type this once on a new phone, then pick their name and enter their PIN.</Text>
      {error ? <Banner tone="error">{error}</Banner> : null}
      {props.canChange && props.loaded ? (
        confirming ? (
          <View style={styles.gap}>
            <Banner tone="warn">
              The old code will stop working. Phones set up with it will ask for the new code at their next login.
            </Banner>
            <Button label="Yes, make a new code" onPress={makeNew} busy={busy} />
            <Button label="Cancel" variant="secondary" onPress={() => setConfirming(false)} />
          </View>
        ) : (
          <Button
            label={props.code ? 'Make a new code' : 'Make farm code'}
            icon="key-variant"
            variant="secondary"
            busy={busy}
            onPress={props.code ? () => setConfirming(true) : makeNew}
          />
        )
      ) : null}
    </View>
  );
}

/** Tick boxes for the features an Employee may use on the farm phone. */
function FeatureTicks(props: { value: Permission[]; onChange: (next: Permission[]) => void }) {
  const toggle = (p: Permission) =>
    props.onChange(EMPLOYEE_PERMISSIONS.filter((x) => (x === p ? !props.value.includes(p) : props.value.includes(x))));
  return (
    <View>
      <Text style={styles.muted}>What they see on the phone · फ़ोन पर क्या दिखे</Text>
      {EMPLOYEE_PERMISSIONS.map((p) => (
        <CheckBox
          key={p}
          en={PERMISSION_LABELS[p].en}
          hi={PERMISSION_LABELS[p].hi}
          checked={props.value.includes(p)}
          onPress={() => toggle(p)}
        />
      ))}
    </View>
  );
}

function features(list: Permission[] | undefined): string {
  const names = (list ?? PRESETS.worker).map((p) => PERMISSION_LABELS[p].en);
  return names.length ? `Can use: ${names.join(', ')}` : 'Can use: nothing yet';
}

function AddWorker({
  onAdd,
}: {
  onAdd: (name: string, pin: string, permissions?: Permission[]) => Promise<string | null>;
}) {
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [ticked, setTicked] = useState<Permission[]>(PRESETS.worker);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);

  async function add() {
    setBusy(true);
    setAdded(null);
    const message = await onAdd(name, pin, ticked);
    setError(message);
    if (!message) {
      setAdded(name.trim());
      setName('');
      setPin('');
    }
    setBusy(false);
  }

  return (
    <View style={styles.card} testID="add-worker-card">
      <Heading en="Add a worker" hi="मज़दूर जोड़ें" />
      <TextInput
        accessibilityLabel="Worker name"
        placeholder="Name · नाम"
        placeholderTextColor={colors.muted}
        value={name}
        onChangeText={setName}
        maxLength={60}
        style={styles.input}
      />
      <TextInput
        accessibilityLabel="New worker PIN"
        placeholder="PIN (4–6 digits)"
        placeholderTextColor={colors.muted}
        keyboardType="number-pad"
        value={pin}
        onChangeText={(t) => setPin(t.replace(/\D/g, ''))}
        maxLength={6}
        style={styles.input}
      />
      <FeatureTicks value={ticked} onChange={setTicked} />
      {error ? <Banner tone="error">{error}</Banner> : null}
      {added ? <Banner tone="info">{`${added} added. Tell them their PIN.`}</Banner> : null}
      <Button
        label="Add worker"
        icon="account-plus"
        onPress={add}
        busy={busy}
        disabled={!name.trim() || !validPin(pin)}
      />
    </View>
  );
}

function WorkerList(props: {
  workers: ManagedWorker[] | null;
  onUpdate: (id: string, patch: WorkerPatch) => Promise<string | null>;
}) {
  if (!props.workers) return <ActivityIndicator color={colors.primary} />;
  return (
    <View style={styles.gap}>
      <Heading en={`Workers (${props.workers.length})`} hi="मज़दूर" />
      {props.workers.length === 0 ? <Text style={styles.muted}>No workers yet.</Text> : null}
      {props.workers.map((w) => (
        <WorkerRow key={w.id} worker={w} onUpdate={props.onUpdate} />
      ))}
    </View>
  );
}

function status(w: ManagedWorker): string {
  if (!w.active) return 'Turned off';
  if (w.locked) return 'Locked for a while (wrong PINs)';
  if (!w.lastLoginAt) return 'Never logged in';
  return `Last login ${new Date(w.lastLoginAt).toLocaleDateString()}`;
}

function WorkerRow(props: { worker: ManagedWorker; onUpdate: (id: string, patch: WorkerPatch) => Promise<string | null> }) {
  const w = props.worker;
  const [resetting, setResetting] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [ticked, setTicked] = useState<Permission[]>(w.permissions ?? PRESETS.worker);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function update(patch: WorkerPatch) {
    setBusy(true);
    const message = await props.onUpdate(w.id, patch);
    setError(message);
    setBusy(false);
    if (!message) {
      setResetting(false);
      setChoosing(false);
      setPin('');
    }
  }

  return (
    <View style={[styles.card, !w.active && styles.off]} testID={`worker-${w.id}`}>
      <Text style={styles.name}>{w.name}</Text>
      <Text style={styles.muted}>{status(w)}</Text>
      <Text style={styles.muted}>{features(w.permissions)}</Text>
      {error ? <Banner tone="error">{error}</Banner> : null}
      {choosing ? (
        <View style={styles.gap}>
          <FeatureTicks value={ticked} onChange={setTicked} />
          <Button label="Save" onPress={() => update({ permissions: ticked })} busy={busy} />
          <Button label="Cancel" variant="secondary" onPress={() => setChoosing(false)} />
        </View>
      ) : resetting ? (
        <View style={styles.gap}>
          <TextInput
            accessibilityLabel={`New PIN for ${w.name}`}
            placeholder="New PIN (4–6 digits)"
            placeholderTextColor={colors.muted}
            keyboardType="number-pad"
            value={pin}
            onChangeText={(t) => setPin(t.replace(/\D/g, ''))}
            maxLength={6}
            style={styles.input}
          />
          <Button label="Save PIN" onPress={() => update({ pin })} busy={busy} disabled={!validPin(pin)} />
          <Button label="Cancel" variant="secondary" onPress={() => setResetting(false)} />
        </View>
      ) : (
        <View style={styles.row}>
          <View style={styles.flex}>
            <Button
              label="Reset PIN"
              accessibilityLabel={`Reset PIN for ${w.name}`}
              icon="lock-reset"
              variant="secondary"
              onPress={() => setResetting(true)}
            />
          </View>
          <View style={styles.flex}>
            <Button
              label="What they see"
              accessibilityLabel={`Choose what ${w.name} sees`}
              icon="eye-check"
              variant="secondary"
              onPress={() => setChoosing(true)}
            />
          </View>
          <View style={styles.flex}>
            <Button
              label={w.active ? 'Turn off' : 'Turn on'}
              accessibilityLabel={w.active ? `Turn off ${w.name}` : `Turn on ${w.name}`}
              icon={w.active ? 'account-off' : 'account-check'}
              variant="secondary"
              busy={busy}
              onPress={() => update({ active: !w.active })}
            />
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16, paddingBottom: 32 },
  gap: { gap: 10 },
  // Side by side when there is room, stacked on narrow phones.
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  flex: { flexGrow: 1, flexBasis: 150 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    gap: 10,
  },
  off: { opacity: 0.7 },
  code: { fontSize: 32, fontWeight: '800', letterSpacing: 4, color: colors.primaryDark },
  muted: { fontSize: 14, color: colors.muted },
  name: { fontSize: 18, fontWeight: '700', color: colors.text },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    minHeight: 52,
    fontSize: 18,
    color: colors.text,
  },
});
