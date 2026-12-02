import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Text } from 'react-native-paper';
import { Banner, Button, Header, Heading, Screen, Tap, TextField } from '../components/ui';
import { OfflineLine } from '../components/records';
import { AccessGrid } from '../components/AccessGrid';
import { TOUCH, ownerColors as colors, radius } from '../components/theme';
import { useOwner } from '../lib/owner';
import { modeBadge } from '../lib/records/access';
import { AREAS, MEMBER_ROLES, PRESETS, ROLE_LABELS, describeAccess, farmCan, normalize, presetOf } from '../lib/permissions';
import { accessFor, looksLikeEmail, usePeople } from '../lib/usePeople';
import { sinceLabel } from '../lib/records/format';
import type { AccessInput, FarmInvite, FarmPerson, MemberRole, Permission } from '../lib/types';

type Save = (access: AccessInput) => Promise<string | null>;

/**
 * Team screen: who can sign in with Google, and their role: Owner (changes
 * everything), Manager (changes Field and Sales, views Team) or Viewer
 * (views everything). "Custom" sets None / Read / Write for each area.
 */
export default function PeopleScreen() {
  const router = useRouter();
  const owner = useOwner();
  const data = usePeople();

  // Wait for the saved sign-in before deciding (a reload lands here directly).

  if (!owner.ready) return null;

  if (!owner.farm) return <Redirect href="/" />;
  if (!farmCan(owner.farm, 'team:read')) return <Redirect href="/owner" />;
  const canChange = farmCan(owner.farm, 'team:write');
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
        {canChange ? <Invite onInvite={data.invite} /> : null}
        {data.people ? (
          <>
            <View style={styles.gap}>
              <Heading en={`People (${data.people.members.length})`} hi="लोग" />
              {data.people.members.map((m) => (
                <PersonCard
                  key={m.id}
                  person={m}
                  canChange={canChange}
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
                    canChange={canChange}
                    onSave={(a) => data.updateInvite(i.id, a)}
                    onRemove={() => data.removeInvite(i.id)}
                  />
                ))}
              </View>
            ) : null}
          </>
        ) : data.offline ? null : (
          <ActivityIndicator color={colors.primary} />
        )}
      </ScrollView>
    </Screen>
  );
}

function Invite({ onInvite }: { onInvite: (email: string, access: AccessInput) => Promise<string | null> }) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [key, setKey] = useState(0);

  async function send(access: AccessInput) {
    setBusy(true);
    setSent(null);
    const message = await onInvite(email, access);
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
      <Text style={styles.muted}>They sign in with this Google email. Workers without email go on the Workers screen.</Text>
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
        permissions={PRESETS.manager}
        saveLabel="Send invite"
        busy={busy}
        disabled={!looksLikeEmail(email)}
        onSave={send}
      />
    </View>
  );
}

type Choice = MemberRole | 'custom';
const CHOICES: { key: Choice; en: string; hi: string; note: string }[] = [
  ...MEMBER_ROLES.map((r) => ({ key: r, ...ROLE_LABELS[r] })),
  { key: 'custom', en: 'Custom', hi: 'अपनी पसंद', note: 'Pick None, Read or Write for each area' },
];

/** Owner / Manager / Viewer / Custom; Custom opens None / Read / Write per area. */
function AccessEditor(props: {
  role: MemberRole;
  permissions: Permission[];
  saveLabel: string;
  onSave: Save;
  onCancel?: () => void;
  busy?: boolean;
  disabled?: boolean;
}) {
  const [choice, setChoice] = useState<Choice>(presetOf(props.permissions) ?? 'custom');
  const [granted, setGranted] = useState<Permission[]>(normalize(props.permissions));
  const picked = CHOICES.find((c) => c.key === choice) as (typeof CHOICES)[number];

  function save() {
    const access = choice === 'custom' ? accessFor(props.role, granted) : { role: choice };
    void props.onSave(access);
  }

  return (
    <View style={styles.gap}>
      <View style={styles.row}>
        {CHOICES.map((c) => {
          const on = c.key === choice;
          return (
            <Tap
              key={c.key}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`Role ${c.en}`}
              onPress={() => {
                setChoice(c.key);
                if (c.key !== 'custom') setGranted(PRESETS[c.key]);
              }}
              style={[styles.chip, on && styles.chipOn]}
            >
              <Text style={[styles.chipText, on && styles.chipTextOn]}>
                {c.en} · {c.hi}
              </Text>
            </Tap>
          );
        })}
      </View>
      <Text style={styles.muted}>{picked.note}</Text>
      {choice === 'custom' ? <AccessGrid areas={AREAS} value={granted} onChange={setGranted} /> : null}
      <Button label={props.saveLabel} icon="check" busy={props.busy} disabled={props.disabled} onPress={save} />
      {props.onCancel ? <Button label="Cancel" variant="secondary" onPress={props.onCancel} /> : null}
    </View>
  );
}


/** A person or an invite: summary, then Change / Remove. */
function AccessCard(props: {
  title: string;
  subtitle: string;
  testID: string;
  access: { role: MemberRole; permissions: Permission[] };
  removeLabel?: string;
  /** False for people with Read only on Team: they see the list, no buttons. */
  canChange: boolean;
  onSave: Save;
  onRemove: () => Promise<string | null>;
}) {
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
      <Text style={styles.muted}>{describeAccess(props.access.permissions)}</Text>
      {error ? <Banner tone="error">{error}</Banner> : null}
      {editing ? (
        <AccessEditor
          role={props.access.role}
          permissions={props.access.permissions}
          saveLabel="Save"
          busy={busy}
          onSave={(a) => act(() => props.onSave(a))}
          onCancel={() => setEditing(false)}
        />
      ) : confirming ? (
        <View style={styles.gap}>
          <Banner tone="warn">{`${props.title} will no longer be able to sign in to this farm.`}</Banner>
          <Button label={`Yes, ${props.removeLabel?.toLowerCase()}`} busy={busy} onPress={() => void act(props.onRemove)} />
          <Button label="Cancel" variant="secondary" onPress={() => setConfirming(false)} />
        </View>
      ) : !props.canChange ? null : (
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

function PersonCard(props: { person: FarmPerson; canChange: boolean; onSave: Save; onRemove: () => Promise<string | null> }) {
  const m = props.person;
  const title = (m.name ?? m.email ?? 'Someone') + (m.isYou ? ' (you)' : '');
  const login = m.lastLoginAt ? `Last sign-in ${sinceLabel(m.lastLoginAt)}` : 'Never signed in';
  return (
    <AccessCard
      title={title}
      subtitle={[m.name ? m.email : null, login].filter(Boolean).join(' · ')}
      testID={`person-${m.id}`}
      access={m}
      removeLabel={m.isYou ? undefined : 'Remove access'}
      canChange={props.canChange}
      onSave={props.onSave}
      onRemove={props.onRemove}
    />
  );
}

function InviteCard(props: { invite: FarmInvite; canChange: boolean; onSave: Save; onRemove: () => Promise<string | null> }) {
  const i = props.invite;
  return (
    <AccessCard
      title={i.email}
      subtitle="Invited, not signed in yet"
      testID={`invite-${i.id}`}
      access={i}
      removeLabel="Cancel invite"
      canChange={props.canChange}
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
