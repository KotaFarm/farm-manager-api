import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Icon, Text } from 'react-native-paper';
import { AddFab } from '../components/ownerNav';
import { EditSheet, OfflineLine } from '../components/records';
import { Banner, Button, Header, Heading, Screen, Tap, TextField } from '../components/ui';
import { ownerColors as colors, radius } from '../components/theme';
import { useOwner } from '../lib/owner';
import { tabFor } from '../lib/ownerNav';
import { modeBadge } from '../lib/records/access';
import { canSeeFarmCode, farmCan, levelOf } from '../lib/permissions';
import { copyText, joinMessage, shareOnWhatsApp } from '../lib/share';
import { sinceLabel } from '../lib/records/format';
import { useWorkers, validPin } from '../lib/useWorkers';
import type { ManagedWorker, Permission, WorkerPatch } from '../lib/types';

/**
 * Team screen: one slim row per worker (tap for Reset PIN, Gmail, Turn off
 * in a bottom sheet), "+ Worker" in the corner like the other lists, and the
 * farm code (Copy, Share on WhatsApp). Read on Team to look; Write to change.
 */
export default function WorkersScreen() {
  const router = useRouter();
  const owner = useOwner();
  const data = useWorkers();
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  // Wait for the saved sign-in before deciding (a reload lands here directly).

  if (!owner.ready) return null;

  if (!owner.farm) return <Redirect href="/" />;
  const canChange = farmCan(owner.farm, 'team:write');

  const tab = tabFor(owner.farm, 'workers');
  // A bottom tab (an Admin's Workers / Hours) has no back arrow; opened from More it does.
  const leave = tab === 'menu' ? () => (router.canGoBack() ? router.back() : router.replace('/more')) : undefined;

  return (
    <Screen mode="owner" tab={tab} fab={canChange && !adding ? <AddFab label="Worker" onPress={() => setAdding(true)} testID="new-worker" /> : null}>
      <Header badge={modeBadge(owner.farm.role)} title="Workers" onBack={leave} />
      <ScrollView contentContainerStyle={styles.body}>
        {data.error ? (
          <View style={styles.gap}>
            <Banner tone="error">{data.error}</Banner>
            <Button label="Try again" icon="refresh" variant="secondary" onPress={data.refresh} />
          </View>
        ) : null}
        {data.offline ? <OfflineLine saved={!!data.workers} onPress={() => void data.refresh()} /> : null}
        <WorkerList workers={data.workers} offline={data.offline} onOpen={setOpenId} />
        {canSeeFarmCode(owner.farm) ? (
          <FarmCode
            code={data.joinCode?.code ?? null}
            farmName={owner.farm.name}
            farmSlug={owner.farm.slug}
            loaded={!!data.joinCode}
            offline={data.offline}
            canChange={canChange}
            onNew={data.newJoinCode}
          />
        ) : null}
      </ScrollView>
      <EditSheet visible={adding} title="Add a worker" onClose={() => setAdding(false)}>
        <AddWorker onAdd={data.addWorker} />
      </EditSheet>
      <WorkerSheet worker={data.workers?.find((w) => w.id === openId) ?? null} canChange={canChange} onUpdate={data.updateWorker} onClose={() => setOpenId(null)} />
    </Screen>
  );
}

function FarmCode(props: {
  code: string | null;
  farmName: string;
  farmSlug: string;
  loaded: boolean;
  offline: boolean;
  canChange: boolean;
  onNew: () => Promise<string | null>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function copy() {
    setCopied(await copyText(props.code as string));
  }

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
        <Text style={styles.muted}>{props.loaded ? 'No farm code to show yet.' : props.offline ? 'Shows when there is signal.' : 'Loading…'}</Text>
      )}
      <Text style={styles.muted}>Workers type this once on a new phone, then pick their name and enter their PIN.</Text>
      {props.code ? (
        <View style={styles.row}>
          <View style={styles.flex}>
            <Button label={copied ? 'Copied' : 'Copy'} icon={copied ? 'check' : 'content-copy'} variant="secondary" onPress={copy} />
          </View>
          <View style={styles.flex}>
            <Button
              label="WhatsApp"
              accessibilityLabel="Share on WhatsApp"
              icon="whatsapp"
              variant="secondary"
              onPress={() => void shareOnWhatsApp(joinMessage(props.farmName, props.code as string, props.farmSlug))}
            />
          </View>
        </View>
      ) : null}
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

/**
 * Every worker adds field entries. Someone limited by an older version
 * (look only, or nothing) is shown as such, with a button to put it back.
 */
function limited(list: Permission[] | undefined): string | null {
  if (!list) return null;
  const level = levelOf(list, 'field');
  if (level === 'write') return null;
  return level === 'read' ? 'Can only look at their entries' : 'Can’t use the farm phone';
}

function AddWorker({
  onAdd,
}: {
  onAdd: (name: string, pin: string, permissions?: Permission[], email?: string) => Promise<string | null>;
}) {
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);

  async function add() {
    setBusy(true);
    setAdded(null);
    const message = await onAdd(name, pin, undefined, email);
    setError(message);
    if (!message) {
      setAdded(name.trim());
      setName('');
      setPin('');
      setEmail('');
    }
    setBusy(false);
  }

  return (
    <View style={styles.gap} testID="add-worker-card">
      <TextField
        label="Name"
        accessibilityLabel="Worker name"
        placeholder="Name"
        value={name}
        onChangeText={setName}
        maxLength={60}
      />
      <TextField
        label="PIN (6 digits)"
        accessibilityLabel="New worker PIN"
        placeholder="PIN (6 digits)"
        keyboardType="number-pad"
        value={pin}
        onChangeText={(t) => setPin(t.replace(/\D/g, ''))}
        maxLength={6}
      />
      <TextField
        label="Gmail (optional) · जीमेल"
        accessibilityLabel="New worker Gmail"
        placeholder="name@gmail.com"
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        value={email}
        onChangeText={setEmail}
        maxLength={254}
      />
      <Text style={styles.muted}>With a Gmail they can also sign in with Google, no PIN needed.</Text>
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

function WorkerList(props: { workers: ManagedWorker[] | null; offline: boolean; onOpen: (id: string) => void }) {
  if (!props.workers) return props.offline ? null : <ActivityIndicator color={colors.primary} />;
  return (
    <View style={styles.list}>
      <Heading en={`Workers (${props.workers.length})`} hi="मज़दूर" />
      {props.workers.length === 0 ? <Text style={styles.muted}>No workers yet. Tap “+ Worker”, then give them the farm code and their PIN, or add their Gmail so they can sign in with Google.</Text> : null}
      {props.workers.map((w) => (
        <Tap
          key={w.id}
          accessibilityRole="button"
          accessibilityLabel={`${w.name}, ${status(w)}`}
          testID={`worker-${w.id}`}
          onPress={() => props.onOpen(w.id)}
          style={[styles.slim, !w.active && styles.off]}
        >
          <View style={styles.slimText}>
            <Text style={styles.name}>{w.name}</Text>
            <Text style={styles.muted} numberOfLines={1}>
              {status(w)} · {w.googleLinked || w.email ? 'Google' : 'PIN'}
              {limited(w.permissions) ? ' · limited' : ''}
              {w.shortPin ? ' · old PIN' : ''}
              {w.hasPin === false ? ' · no PIN' : ''}
            </Text>
          </View>
          <Icon source="chevron-right" size={22} color={colors.muted} />
        </Tap>
      ))}
    </View>
  );
}

/** One worker's details and actions, in a bottom sheet. */
function WorkerSheet(props: {
  worker: ManagedWorker | null;
  canChange: boolean;
  onUpdate: (id: string, patch: WorkerPatch) => Promise<string | null>;
  onClose: () => void;
}) {
  return (
    <EditSheet visible={!!props.worker} title={props.worker?.name ?? ''} onClose={props.onClose}>
      {props.worker ? <WorkerRow key={props.worker.id} worker={props.worker} canChange={props.canChange} onUpdate={props.onUpdate} /> : null}
    </EditSheet>
  );
}

function status(w: ManagedWorker): string {
  if (!w.active) return 'Turned off';
  if (w.locked) return 'Locked for a while (wrong PINs)';
  if (!w.lastLoginAt) return 'Never logged in';
  return `Last login ${sinceLabel(w.lastLoginAt)}`;
}

function googleNote(w: ManagedWorker): string {
  if (w.googleLinked) return w.email ? `Google sign-in: ${w.email}` : 'Google sign-in linked';
  if (w.email) return `Google sign-in: ${w.email} (not used yet)`;
  return 'PIN only';
}

/** Added by Gmail on People & roles: Google only until an owner sets a PIN. */
function pinNote(w: ManagedWorker): string {
  return w.hasPin === false ? ' · No PIN yet' : '';
}

function WorkerRow(props: {
  worker: ManagedWorker;
  canChange: boolean;
  onUpdate: (id: string, patch: WorkerPatch) => Promise<string | null>;
}) {
  const w = props.worker;
  const note = limited(w.permissions);
  const [resetting, setResetting] = useState(false);
  const [editingEmail, setEditingEmail] = useState(false);
  const [editingPhone, setEditingPhone] = useState(false);
  const [phone, setPhone] = useState(w.phone ?? '');
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(w.name);
  const [email, setEmail] = useState(w.email ?? '');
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
      setEditingEmail(false);
      setEditingPhone(false);
      setRenaming(false);
      setPin('');
    }
  }

  return (
    <View style={styles.gap} testID={`worker-detail-${w.id}`}>
      <Text style={styles.muted}>{status(w)}</Text>
      {note ? <Text style={styles.muted}>{note}</Text> : null}
      <Text style={styles.muted} testID={`google-${w.id}`}>{googleNote(w) + pinNote(w)}</Text>
      {w.phone ? (
        <Text style={styles.muted} testID={`phone-${w.id}`}>
          Code by SMS: {w.phone}
        </Text>
      ) : null}
      {w.shortPin ? (
        <Text style={styles.muted} testID={`shortpin-${w.id}`}>
          Old short PIN: tap Reset PIN and give them a new 6-digit one.
        </Text>
      ) : null}
      {error ? <Banner tone="error">{error}</Banner> : null}
      {renaming ? (
        <View style={styles.gap}>
          <TextField label="Name · नाम" accessibilityLabel={`New name for ${w.name}`} value={name} onChangeText={setName} maxLength={60} />
          <Button label="Save name" onPress={() => update({ name: name.trim() })} busy={busy} disabled={!name.trim() || name.trim() === w.name} />
          <Button label="Cancel" variant="secondary" onPress={() => setRenaming(false)} />
        </View>
      ) : editingEmail ? (
        <View style={styles.gap}>
          <TextField
            label="Gmail · जीमेल"
            accessibilityLabel={`Gmail for ${w.name}`}
            placeholder="name@gmail.com"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            value={email}
            onChangeText={setEmail}
            maxLength={254}
          />
          <Button label={email.trim() ? 'Save Gmail' : 'Remove Gmail'} onPress={() => update({ email: email.trim() })} busy={busy} />
          <Button label="Cancel" variant="secondary" onPress={() => setEditingEmail(false)} />
        </View>
      ) : editingPhone ? (
        <View style={styles.gap}>
          <TextField
            label="Mobile number · मोबाइल नंबर"
            accessibilityLabel={`Mobile number for ${w.name}`}
            placeholder="98765 43210"
            keyboardType="phone-pad"
            value={phone}
            onChangeText={setPhone}
            maxLength={24}
          />
          <Text style={styles.muted}>If they forget their PIN, they can get a sign-in code by SMS on this number.</Text>
          <Button label={phone.trim() ? 'Save number' : 'Remove number'} onPress={() => update({ phone: phone.trim() })} busy={busy} />
          <Button label="Cancel" variant="secondary" onPress={() => setEditingPhone(false)} />
        </View>
      ) : resetting ? (
        <View style={styles.gap}>
          <TextField
            label="New PIN (6 digits)"
            accessibilityLabel={`New PIN for ${w.name}`}
            placeholder="New PIN (6 digits)"
            keyboardType="number-pad"
            value={pin}
            onChangeText={(t) => setPin(t.replace(/\D/g, ''))}
            maxLength={6}
          />
          <Button label="Save PIN" onPress={() => update({ pin })} busy={busy} disabled={!validPin(pin)} />
          <Button label="Cancel" variant="secondary" onPress={() => setResetting(false)} />
        </View>
      ) : !props.canChange ? null : (
        <View style={styles.row}>
          <View style={styles.flex}>
            <Button
              label="Rename"
              accessibilityLabel={`Rename ${w.name}`}
              icon="pencil"
              variant="secondary"
              onPress={() => {
                setName(w.name);
                setRenaming(true);
              }}
            />
          </View>
          <View style={styles.flex}>
            <Button
              label={w.hasPin === false ? 'Set PIN' : 'Reset PIN'}
              accessibilityLabel={`${w.hasPin === false ? 'Set' : 'Reset'} PIN for ${w.name}`}
              icon="lock-reset"
              variant="secondary"
              onPress={() => setResetting(true)}
            />
          </View>
          <View style={styles.flex}>
            <Button
              label={w.email ? 'Change Gmail' : 'Add Gmail'}
              accessibilityLabel={`${w.email ? 'Change' : 'Add'} Gmail for ${w.name}`}
              icon="google"
              variant="secondary"
              onPress={() => {
                setEmail(w.email ?? '');
                setEditingEmail(true);
              }}
            />
          </View>
          <View style={styles.flex}>
            <Button
              label={w.phone ? 'Change mobile' : 'Add mobile'}
              accessibilityLabel={`${w.phone ? 'Change' : 'Add'} mobile number for ${w.name}`}
              icon="key-variant"
              variant="secondary"
              onPress={() => {
                setPhone(w.phone ?? '');
                setEditingPhone(true);
              }}
            />
          </View>
          {note ? (
            <View style={styles.flex}>
              <Button
                label="Let them add entries"
                accessibilityLabel={`Let ${w.name} add entries`}
                icon="check"
                variant="secondary"
                busy={busy}
                onPress={() => update({ permissions: ['field:write'] })}
              />
            </View>
          ) : null}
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
  body: { padding: 16, gap: 16, paddingBottom: 96 }, // room for the + button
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
  list: { gap: 8 },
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
  code: { fontSize: 32, fontWeight: '800', letterSpacing: 4, color: colors.primaryDark },
  muted: { fontSize: 14, color: colors.muted },
  name: { fontSize: 18, fontWeight: '700', color: colors.text },
});
