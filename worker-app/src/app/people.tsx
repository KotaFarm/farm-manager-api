import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Text } from 'react-native-paper';
import { Banner, Button, Header, Heading, Screen, Tap, TextField } from '../components/ui';
import { OfflineLine } from '../components/records';
import { TOUCH, ownerColors as colors, radius } from '../components/theme';
import { useOwner } from '../lib/owner';
import { modeBadge } from '../lib/records/access';
import { MEMBER_ROLES, ROLE_LABELS, farmCan, roleOf } from '../lib/permissions';
import { looksLikeEmail, usePeople } from '../lib/usePeople';
import { sinceLabel } from '../lib/records/format';
import { useUsage } from '../lib/useUsage';
import { UsageInsights } from '../components/UsageInsights';
import type { AccessInput, FarmInvite, FarmPerson, ManagedWorker, PeopleRole, WorkerInvite } from '../lib/types';

type Save = (access: AccessInput) => Promise<string | null>;
type SaveWorker = (pick: WorkerInvite) => Promise<string | null>;
/** Every role picker: the member roles, then Worker (Google sign-in to a worker account). */
const ROLES: PeopleRole[] = [...MEMBER_ROLES, 'worker'];
const WORKER_LABEL = {
  en: 'Worker',
  hi: 'मज़दूर',
  note: 'Signs in with Google straight to their worker account: their own work and harvest entries. No PIN needed.',
};
function labelOf(role: PeopleRole) {
  return role === 'worker' ? WORKER_LABEL : ROLE_LABELS[role];
}

/**
 * People & roles (Owners only): who can sign in with Google, and their one
 * role: Owner, Manager, Admin (office) or Viewer. Each role's abilities are
 * fixed in lib/permissions.ts; there is no per-person tick list.
 * Worker is a role like the others: inviting as Worker gives the Gmail to
 * a worker (an existing one, or a new one with no PIN); changing a person
 * or invite to Worker moves them to a worker (the API links or makes it and
 * ends their member access); changing a worker with Google to another role
 * invites their Gmail with it and turns the worker off. Google then opens
 * the screens of their one role.
 */
export default function PeopleScreen() {
  const router = useRouter();
  const owner = useOwner();
  const data = usePeople();
  const usage = useUsage();

  // Wait for the saved sign-in before deciding (a reload lands here directly).

  if (!owner.ready) return null;

  if (!owner.farm) return <Redirect href="/" />;
  if (!farmCan(owner.farm, 'setup:write')) return <Redirect href="/owner" />;
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/more'));

  return (
    <Screen mode="owner" tab="menu">
      <Header badge={modeBadge(owner.farm.role)} title="People" onBack={leave} />
      <ScrollView contentContainerStyle={styles.body}>
        {data.error ? (
          <View style={styles.gap}>
            <Banner tone="error">{data.error}</Banner>
            <Button label="Try again" icon="refresh" variant="secondary" onPress={data.refresh} />
          </View>
        ) : null}
        {data.offline ? <OfflineLine saved={!!data.people} onPress={() => void data.refresh()} /> : null}
        <Invite
          onInvite={data.invite}
          onInviteWorker={data.inviteWorker}
          workers={data.workers ?? []}
        />
        {data.people ? (
          <>
            <View style={styles.gap}>
              <Heading en={`People (${data.people.members.length})`} hi="लोग" />
              {data.people.members.map((m) => (
                <PersonCard
                  key={m.id}
                  person={m}
                  onSave={(a) => data.updatePerson(m.id, a)}
                  onRemove={() => data.removePerson(m.id)}
                />
              ))}
            </View>
            {data.people.invites.length ? (
              <View style={styles.gap}>
                <Heading en="Waiting to sign in" hi="लॉग इन बाकी" />
                {data.people.invites.map((i) => (
                  <InviteCard
                    key={i.id}
                    invite={i}
                      onSave={(a) => data.updateInvite(i.id, a)}
                    onRemove={() => data.removeInvite(i.id)}
                  />
                ))}
              </View>
            ) : null}
            <GoogleWorkers
              workers={data.workers ?? []}
              onSave={data.setWorkerRole}
              onOpen={() => router.push('/workers')}
            />
          </>
        ) : data.offline ? null : (
          <ActivityIndicator color={colors.primary} />
        )}
        <UsageInsights summary={usage.summary} error={usage.error} />
      </ScrollView>
    </Screen>
  );
}

function Invite(props: {
  onInvite: (email: string, access: AccessInput) => Promise<string | null>;
  onInviteWorker: (email: string, pick: WorkerInvite) => Promise<string | null>;
  workers: ManagedWorker[];
}) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [key, setKey] = useState(0);

  async function send(action: () => Promise<string | null>) {
    setBusy(true);
    setSent(null);
    const message = await action();
    setError(message);
    if (!message) {
      setSent(email.trim());
      setEmail('');
      setKey((k) => k + 1); // fresh choices for the next person
    }
    setBusy(false);
    return message;
  }

  return (
    <View style={styles.card}>
      <Heading en="Invite someone" hi="किसी को जोड़ें" />
      <Text style={styles.muted}>
        They sign in with this Google email. Pick Worker for someone who records their own work. Workers without email go on the
        Workers screen.
      </Text>
      <TextField
        label="Google email"
        accessibilityLabel="Google email"
        placeholder="name@gmail.com"
        autoCapitalize="none"
        keyboardType="email-address"
        value={email}
        onChangeText={setEmail}
        maxLength={200}
      />
      {error ? <Banner tone="error">{error}</Banner> : null}
      {sent ? <Banner tone="info">{`${sent} can now sign in.`}</Banner> : null}
      <AccessEditor
        key={key}
        role="manager"
        saveLabel="Send invite"
        busy={busy}
        disabled={!looksLikeEmail(email)}
        onSave={(access) => send(() => props.onInvite(email, access))}
        worker={{ workers: props.workers, onSave: (pick) => send(() => props.onInviteWorker(email, pick)) }}
      />
    </View>
  );
}

/**
 * Pick one role; the line under it says what that role may do. With
 * `worker` (the invite form) picking Worker also asks which worker.
 */
function AccessEditor(props: {
  role: PeopleRole;
  saveLabel: string;
  onSave: Save;
  onCancel?: () => void;
  busy?: boolean;
  disabled?: boolean;
  worker?: { workers: ManagedWorker[]; onSave: SaveWorker };
}) {
  const [role, setRole] = useState<PeopleRole>(props.role);

  return (
    <View style={styles.gap}>
      <View style={styles.row}>
        {ROLES.map((r) => {
          const on = r === role;
          const label = labelOf(r);
          return (
            <Tap
              key={r}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`Role ${label.en}`}
              onPress={() => setRole(r)}
              style={[styles.chip, on && styles.chipOn]}
            >
              <Text style={[styles.chipText, on && styles.chipTextOn]}>
                {label.en} · {label.hi}
              </Text>
            </Tap>
          );
        })}
      </View>
      {role === 'worker' && props.worker ? (
        <WorkerPick {...props.worker} busy={props.busy} disabled={props.disabled} />
      ) : (
        <>
          <Text style={styles.muted}>{labelOf(role).note}</Text>
          {role !== props.role && (role === 'worker' || props.role === 'worker') ? (
            <Banner tone="warn">
              {role === 'worker'
                ? 'They move to a worker account (the same worker if one has this Gmail or name). The owner screens close for them.'
                : 'They stop being a worker and get these screens at their next Google sign-in. Their entries stay.'}
            </Banner>
          ) : null}
          <Button
            label={props.saveLabel}
            icon="check"
            busy={props.busy}
            disabled={props.disabled}
            onPress={() => void props.onSave({ role })}
          />
        </>
      )}
      {props.onCancel ? <Button label="Cancel" variant="secondary" onPress={props.onCancel} /> : null}
    </View>
  );
}

/**
 * Worker: which worker gets this Gmail. Workers who have none yet are
 * offered first, so nobody gets a second worker record; or type a new name.
 */
function WorkerPick(props: { workers: ManagedWorker[]; onSave: SaveWorker; busy?: boolean; disabled?: boolean }) {
  const free = props.workers.filter((w) => w.active && !w.email);
  const [picked, setPicked] = useState<string | null>(null);
  const [name, setName] = useState('');
  const pick = free.find((w) => w.id === picked);

  return (
    <View style={styles.gap}>
      <Text style={styles.muted}>{WORKER_LABEL.note}</Text>
      {free.length ? (
        <>
          <Text style={styles.label}>Already a worker? Tap their name</Text>
          <View style={styles.row}>
            {free.map((w) => {
              const on = w.id === picked;
              return (
                <Tap
                  key={w.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`Worker ${w.name}`}
                  onPress={() => setPicked(on ? null : w.id)}
                  style={[styles.chip, on && styles.chipOn]}
                >
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{w.name}</Text>
                </Tap>
              );
            })}
          </View>
        </>
      ) : null}
      {pick ? null : (
        <TextField
          label={free.length ? 'Or a new worker: name' : 'Worker name'}
          accessibilityLabel="New worker name"
          value={name}
          onChangeText={setName}
          maxLength={60}
        />
      )}
      <Button
        label={pick ? `Give ${pick.name} this Gmail` : 'Add worker'}
        icon="check"
        busy={props.busy}
        disabled={props.disabled || (!pick && !name.trim())}
        onPress={() => void props.onSave(pick ? { workerId: pick.id } : { name: name.trim() })}
      />
      <Text style={styles.muted}>No PIN is needed. For a phone without Google, set a PIN on the Workers screen.</Text>
    </View>
  );
}

/**
 * Workers who sign in with Google, with Change like everyone else (their
 * Gmail and PIN are managed on the Workers screen). Turned-off workers are
 * left out: they can't sign in.
 */
function GoogleWorkers(props: { workers: ManagedWorker[]; onSave: (id: string, access: AccessInput) => Promise<string | null>; onOpen: () => void }) {
  const withGmail = props.workers.filter((w) => w.email && w.active);
  if (!withGmail.length) return null;
  return (
    <View style={styles.gap}>
      <Heading en={`Workers with Google (${withGmail.length})`} hi="गूगल से मज़दूर" />
      {withGmail.map((w) => (
        <AccessCard
          key={w.id}
          title={w.name}
          subtitle={[w.email, w.googleLinked ? 'Signed in' : 'Not signed in yet', w.hasPin === false ? 'No PIN' : null]
            .filter(Boolean)
            .join(' · ')}
          testID={`google-worker-${w.id}`}
          role="worker"
          onSave={(a) => props.onSave(w.id, a)}
        />
      ))}
      <Button label="Manage workers" icon="account-group" variant="secondary" onPress={props.onOpen} />
    </View>
  );
}

/** A person or an invite: summary, then Change / Remove. */
function AccessCard(props: {
  title: string;
  subtitle: string;
  testID: string;
  role: PeopleRole | string;
  removeLabel?: string;
  onSave: Save;
  onRemove?: () => Promise<string | null>;
}) {
  const role: PeopleRole = props.role === 'worker' ? 'worker' : roleOf(props.role);
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function act(action: () => Promise<string | null>) {
    setBusy(true);
    const message = await action();
    setError(message);
    setBusy(false);
    if (!message) {
      setEditing(false);
      setConfirming(false);
    }
    return message;
  }

  return (
    <View style={styles.card} testID={props.testID}>
      <Text style={styles.name}>{props.title}</Text>
      <Text style={styles.muted}>{props.subtitle}</Text>
      <Text style={styles.muted}>{labelOf(role).en}</Text>
      {error ? <Banner tone="error">{error}</Banner> : null}
      {editing ? (
        <AccessEditor
          role={role}
          saveLabel="Save"
          busy={busy}
          onSave={(a) => act(() => props.onSave(a))}
          onCancel={() => setEditing(false)}
        />
      ) : confirming ? (
        <View style={styles.gap}>
          <Banner tone="warn">{`${props.title} will no longer be able to sign in to this farm.`}</Banner>
          <Button label={`Yes, ${props.removeLabel?.toLowerCase()}`} busy={busy} onPress={() => void act(props.onRemove as () => Promise<string | null>)} />
          <Button label="Cancel" variant="secondary" onPress={() => setConfirming(false)} />
        </View>
      ) : (
        <View style={styles.row}>
          <View style={styles.flex}>
            <Button
              label="Change"
              accessibilityLabel={`Change ${props.title}`}
              icon="pencil"
              variant="secondary"
              onPress={() => setEditing(true)}
            />
          </View>
          {props.removeLabel ? (
            <View style={styles.flex}>
              <Button
                label={props.removeLabel}
                accessibilityLabel={`${props.removeLabel} ${props.title}`}
                icon="account-remove"
                variant="secondary"
                onPress={() => setConfirming(true)}
              />
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
}

function PersonCard(props: { person: FarmPerson; onSave: Save; onRemove: () => Promise<string | null> }) {
  const m = props.person;
  const title = (m.name ?? m.email ?? 'Someone') + (m.isYou ? ' (you)' : '');
  const login = m.lastLoginAt ? `Last sign-in ${sinceLabel(m.lastLoginAt)}` : 'Never signed in';
  return (
    <AccessCard
      title={title}
      subtitle={[m.name ? m.email : null, login].filter(Boolean).join(' · ')}
      testID={`person-${m.id}`}
      role={m.role}
      removeLabel={m.isYou ? undefined : 'Remove access'}
      onSave={props.onSave}
      onRemove={props.onRemove}
    />
  );
}

function InviteCard(props: { invite: FarmInvite; onSave: Save; onRemove: () => Promise<string | null> }) {
  const i = props.invite;
  return (
    <AccessCard
      title={i.email}
      subtitle="Invited, not signed in yet"
      testID={`invite-${i.id}`}
      role={i.role}
      removeLabel="Cancel invite"
      onSave={props.onSave}
      onRemove={props.onRemove}
    />
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16, paddingBottom: 32 },
  gap: { gap: 10 },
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
  muted: { fontSize: 14, color: colors.muted },
  label: { fontSize: 15, fontWeight: '600', color: colors.text },
  name: { fontSize: 18, fontWeight: '700', color: colors.text },
  chip: {
    minHeight: TOUCH,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipOn: { borderColor: colors.primary, backgroundColor: colors.primaryTint },
  chipText: { fontSize: 16, fontWeight: '600', color: colors.text },
  chipTextOn: { color: colors.primaryDark },
});
