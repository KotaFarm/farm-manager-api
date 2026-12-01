import { Redirect, useRouter } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Avatar, List, Surface, Text } from 'react-native-paper';
import { ownerColors as c, radius } from '../components/theme';
import { Button, Header, Screen } from '../components/ui';
import { useOwner } from '../lib/owner';
import { teamSections } from '../lib/ownerNav';
import { ROLE_LABELS, roleOf } from '../lib/permissions';
import { modeBadge } from '../lib/records/access';

/** What each Team screen is for, under its name. */
const NOTES: Record<string, string> = {
  workers: 'Farm code, add workers, reset PINs',
  reports: 'Labour hours by worker, work and field',
  people: 'Invite Owners, Managers and Viewers, choose their role',
};

/** Team tab: who is signed in, the people screens they may use, and Sign out. */
export default function TeamScreen() {
  const router = useRouter();
  const owner = useOwner();

  // Wait for the saved sign-in before deciding (a reload lands here directly).

  if (!owner.ready) return null;

  if (!owner.farm) return <Redirect href="/" />;
  const sections = teamSections(owner.farm);
  const name = owner.name ?? 'Signed in';

  async function signOut() {
    await owner.signOut();
    router.replace('/');
  }

  return (
    <Screen mode="owner" tab="team">
      <Header badge={modeBadge(owner.farm.role)} title="Team" />
      <ScrollView contentContainerStyle={styles.body}>
        <Surface elevation={1} style={styles.me}>
          <Avatar.Text size={48} label={name.slice(0, 1).toUpperCase()} color={c.onPrimary} style={{ backgroundColor: c.primary }} />
          <View style={styles.meText}>
            <Text variant="titleMedium" style={styles.meName}>
              {name}
            </Text>
            <Text style={styles.meSub}>
              {ROLE_LABELS[roleOf(owner.farm.role)].en} · {owner.farm.name}
            </Text>
          </View>
        </Surface>

        {sections.length ? (
          <Surface elevation={1} style={styles.list}>
            {sections.map((s, i) => (
              <List.Item
                key={s.key}
                title={s.label}
                description={NOTES[s.key]}
                accessibilityRole="button"
                accessibilityLabel={s.label}
                testID={`open-${s.key}`}
                onPress={() => router.push(s.path as never)}
                left={(props) => <List.Icon {...props} icon={s.icon} color={c.primary} />}
                right={(props) => <List.Icon {...props} icon="chevron-right" />}
                titleStyle={styles.itemTitle}
                style={[styles.item, i > 0 && styles.divider]}
              />
            ))}
          </Surface>
        ) : null}

        <Button label="Sign out" icon="logout" variant="secondary" onPress={signOut} />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16 },
  me: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: radius.lg, backgroundColor: c.surface },
  meText: { flex: 1, gap: 2 },
  meName: { fontWeight: '700', color: c.text },
  meSub: { fontSize: 13, color: c.muted },
  list: { borderRadius: radius.lg, backgroundColor: c.surface, overflow: 'hidden' },
  item: { minHeight: 64, justifyContent: 'center' },
  divider: { borderTopWidth: 1, borderTopColor: c.border },
  itemTitle: { fontWeight: '700', color: c.text },
});
