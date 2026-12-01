import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Banner, Button, CheckBox, Header, Heading, Screen } from '../components/ui';
import { TOUCH, ownerColors as colors, radius } from '../components/theme';
import { useOwner } from '../lib/owner';
import { PERMISSIONS, PERMISSION_LABELS, PRESETS, ROLE_LABELS, farmCan } from '../lib/permissions';
import { accessFor, looksLikeEmail, usePeople } from '../lib/usePeople';
import type { AccessInput, FarmInvite, FarmPerson, MemberRole, Permission } from '../lib/types';

type Save = (access: AccessInput) => Promise<string | null>;

/**
 * Admin screen: who can sign in with Google, as Admin or Manager, and
 * what each person may do. Picking a role ticks its usual boxes; the
 * Admin can then tick or untick any box for that person.
 */
export default function PeopleScreen() {
  const router = useRouter();
  const owner = useOwner();
  const data = usePeople();

  if (!owner.farm) return <Redirect href="/" />;
  if (!farmCan(owner.farm, 'people.manage')) return <Redirect href="/owner" />;
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/owner'));

  return (
    <Screen mode="owner">
      <Header badge="Owner mode · मालिक" title="People · लोग" farm={owner.farm.name} onBack={leave} />
      <ScrollView contentContainerStyle={styles.body}>
        {data.error ? (
          <View style={styles.gap}>
            <Banner tone="error">{data.error}</Banner>
            <Button label="Try again" icon="refresh" variant="secondary" onPress={data.refresh} />
          </View>
        ) : null}
        <Invite onInvite={data.invite} />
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
          </>
        ) : (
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
      setKey((k) => k + 1); // fresh tick boxes for the next person
    }
    setBusy(false);
    return message;
  }

  return (
    <View style={styles.card}>
      <Heading en="Invite someone" hi="किसी को जोड़ें" />
      <Text style={styles.muted}>They sign in with this Google email. Workers without email go on the Workers screen.</Text>
      <TextInput
        accessibilityLabel="Google email"
        placeholder="name@gmail.com"
        placeholderTextColor={colors.muted}
        autoCapitalize="none"
        keyboardType="email-address"
        value={email}
        onChangeText={setEmail}
        maxLength={200}
        style={styles.input}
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

/** Role chips plus one tick box per permission. */
function AccessEditor(props: {
  role: MemberRole;
  permissions: Permission[];
  saveLabel: string;
  onSave: Save;
  onCancel?: () => void;
  busy?: boolean;
  disabled?: boolean;
}) {
  const [role, setRole] = useState<MemberRole>(props.role);
  const [ticked, setTicked] = useState<Permission[]>(props.permissions);

  function pickRole(r: MemberRole) {
    setRole(r);
    setTicked(PRESETS[r]);
  }

  function toggle(p: Permission) {
    setTicked((now) => (now.includes(p) ? now.filter((x) => x !== p) : [...now, p]));
  }

  return (
    <View style={styles.gap}>
      <View style={styles.row}>
        {(['admin', 'manager'] as MemberRole[]).map((r) => {
          const on = r === role;
          return (
            <Pressable
              key={r}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`Role ${ROLE_LABELS[r].en}`}
              onPress={() => pickRole(r)}
              style={[styles.chip, on && styles.chipOn]}
            >
              <Text style={[styles.chipText, on && styles.chipTextOn]}>
                {ROLE_LABELS[r].en} · {ROLE_LABELS[r].hi}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {PERMISSIONS.map((p) => {
        const on = ticked.includes(p);
        return (
          <CheckBox key={p} en={PERMISSION_LABELS[p].en} hi={PERMISSION_LABELS[p].hi} checked={on} onPress={() => toggle(p)} />
        );
      })}
      <Button
        label={props.saveLabel}
        icon="check"
        busy={props.busy}
        disabled={props.disabled}
        onPress={() => void props.onSave(accessFor(role, PERMISSIONS.filter((p) => ticked.includes(p))))}
      />
      {props.onCancel ? <Button label="Cancel" variant="secondary" onPress={props.onCancel} /> : null}
    </View>
  );
}

function summary(a: { role: MemberRole; permissions: Permission[]; usesPreset: boolean }): string {
  const role = ROLE_LABELS[a.role].en;
  return a.usesPreset ? `${role} · usual permissions` : `${role} · ${a.permissions.length} permissions chosen`;
}

/** A person or an invite: summary, then Change / Remove. */
function AccessCard(props: {
  title: string;
  subtitle: string;
  testID: string;
  access: { role: MemberRole; permissions: Permission[]; usesPreset: boolean };
  removeLabel?: string;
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
      <Text style={styles.muted}>{summary(props.access)}</Text>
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
  const login = m.lastLoginAt ? `Last sign-in ${new Date(m.lastLoginAt).toLocaleDateString()}` : 'Never signed in';
  return (
    <AccessCard
      title={title}
      subtitle={[m.name ? m.email : null, login].filter(Boolean).join(' · ')}
      testID={`person-${m.id}`}
      access={m}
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
      access={i}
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
