import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Avatar, List, Surface, Text } from 'react-native-paper';
import { ownerColors as c, radius } from '../components/theme';
import { AppVersion } from '../components/AppUpdate';
import { NotificationSwitches } from '../components/Notifications';
import { AddMenu } from '../components/ownerNav';
import { ViewAsCard } from '../components/ViewAs';
import { Banner, Button, Header, Screen, TextLink } from '../components/ui';
import { api } from '../lib/api';
import { useOwner } from '../lib/owner';
import { moreGroups, type NavLink } from '../lib/ownerNav';
import { ROLE_LABELS, roleOf } from '../lib/permissions';
import { modeBadge } from '../lib/records/access';
import { useFarmReview } from '../lib/useFarmReview';

/**
 * More tab: for looking things up, never for adding (adding is "+ Add").
 * Who is signed in, Reports (farm review, farm health, hours), Lists (crops,
 * buyers, workers), Farm setup (Owners: farm profile, zones, infrastructure,
 * documents, work types, people & roles), View as, Notifications, Sign out,
 * Delete my account and the app version. Each group shows only what this
 * person may open, and leaves out what is already a bottom tab (Workers and
 * Hours for an Admin). Farm review is left out while it is turned off for
 * this farm and has never written one (the API's `on`; Gagan, Dec 2026).
 */
export default function MoreScreen() {
  const router = useRouter();
  const owner = useOwner();
  const review = useFarmReview();
  const reviewOff = !!review.view && !review.view.on && !review.view.review;

  // Wait for the saved sign-in before deciding (a reload lands here directly).

  if (!owner.ready) return null;

  if (!owner.farm) return <Redirect href="/" />;
  const groups = moreGroups(owner.farm)
    .map((g) => ({ ...g, links: reviewOff ? g.links.filter((l) => l.key !== 'farm-review') : g.links }))
    .filter((g) => g.links.length);
  const name = owner.name ?? 'Signed in';

  async function signOut() {
    await owner.signOut();
    router.replace('/');
  }

  return (
    <Screen mode="owner" tab="menu" fab={<AddMenu />}>
      <Header badge={modeBadge(owner.farm.role)} title="More" />
      <ScrollView contentContainerStyle={styles.body}>
        <Surface elevation={1} style={styles.me}>
          <Avatar.Text size={48} label={name.slice(0, 1).toUpperCase()} color={c.onPrimary} style={{ backgroundColor: c.primary }} />
          <View style={styles.meText}>
            <Text variant="titleMedium" style={styles.meName}>
              {name}
            </Text>
            <Text style={styles.meSub}>
              {ROLE_LABELS[roleOf(owner.realRole ?? owner.farm.role)].en} · {owner.farm.name}
            </Text>
          </View>
        </Surface>

        {groups.map((g) => (
          <LinkGroup key={g.key} title={g.title} links={g.links} onOpen={(path) => router.push(path as never)} />
        ))}

        <ViewAsCard />

        <NotificationSwitches farm={owner.farm} token={owner.token} />

        <Button label="Sign out" icon="logout" variant="secondary" onPress={signOut} />
        <DeleteAccount farmName={owner.farm.name} token={owner.token} onDeleted={signOut} />
        <AppVersion />
      </ScrollView>
    </Screen>
  );
}

/** A titled card of links (Farm setup, Team…), one row each with its note. */
function LinkGroup(props: { title: string; links: NavLink[]; onOpen: (path: string) => void }) {
  return (
    <View style={styles.group} testID={`group-${props.title}`}>
      <Text style={styles.groupTitle}>{props.title}</Text>
      <Surface elevation={1} style={styles.list}>
        {props.links.map((s, i) => (
          <List.Item
            key={s.key}
            title={s.label}
            description={s.note}
            accessibilityRole="button"
            accessibilityLabel={s.label}
            testID={`open-${s.key}`}
            onPress={() => props.onOpen(s.path)}
            left={(lp) => <List.Icon {...lp} icon={s.icon} color={c.primary} />}
            right={(lp) => <List.Icon {...lp} icon="chevron-right" />}
            titleStyle={styles.itemTitle}
            style={[styles.item, i > 0 && styles.divider]}
          />
        ))}
      </Surface>
    </View>
  );
}

/**
 * Delete my account (the app stores require it): asks once, then removes the
 * person's Google sign-in, profile and farm access on the server and signs out.
 * The farm's records stay. A farm's only Owner is told to hand over first.
 */
function DeleteAccount(props: { farmName: string; token: () => Promise<string>; onDeleted: () => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await api.deleteAccount(await props.token());
      await props.onDeleted();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
      setBusy(false);
    }
  }

  if (!asking) {
    // Small and red, below Sign out: it can't be undone, so it shouldn't look like an everyday button.
    return <TextLink label="Delete my account" icon="account-remove" danger onPress={() => setAsking(true)} />;
  }
  return (
    <View style={styles.confirm}>
      <Banner tone="warn">
        {`This deletes your sign-in and your access to ${props.farmName}. Work, harvests and sales you entered stay with the farm. This can't be undone.`}
      </Banner>
      {error ? <Banner tone="error">{error}</Banner> : null}
      <Button label="Yes, delete my account" busy={busy} onPress={() => void remove()} />
      <Button label="Cancel" variant="secondary" onPress={() => setAsking(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16, paddingBottom: 110 },
  me: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: radius.lg, backgroundColor: c.surface },
  meText: { flex: 1, gap: 2 },
  meName: { fontWeight: '700', color: c.text },
  meSub: { fontSize: 13, color: c.muted },
  group: { gap: 8 },
  groupTitle: { fontSize: 13, fontWeight: '700', color: c.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  list: { borderRadius: radius.lg, backgroundColor: c.surface, overflow: 'hidden' },
  item: { minHeight: 64, justifyContent: 'center' },
  divider: { borderTopWidth: 1, borderTopColor: c.border },
  itemTitle: { fontWeight: '700', color: c.text },
  confirm: { gap: 8 },
});
