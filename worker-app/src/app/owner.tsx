import { Redirect, useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { Header, Screen, Tile } from '../components/ui';
import { TOUCH, ownerColors as colors, radius } from '../components/theme';
import { firstName, useOwner } from '../lib/owner';
import { farmCan } from '../lib/permissions';

/** Owner / Manager home: one big tile per job, only the jobs this person may do. */
export default function OwnerHomeScreen() {
  const router = useRouter();
  const owner = useOwner();

  if (!owner.farm) return <Redirect href="/" />;
  const isAdmin = owner.farm.role === 'admin';

  async function signOut() {
    await owner.signOut();
    router.replace('/');
  }

  return (
    <Screen mode="owner">
      <Header
        home={false}
        badge={isAdmin ? 'Owner mode · मालिक' : 'Manager mode · मैनेजर'}
        title={owner.name ? `Welcome, ${firstName(owner.name)}` : 'Welcome'}
        farm={owner.farm.name}
        right={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Sign out"
            onPress={signOut}
            style={styles.headerButton}
          >
            <Text style={styles.headerButtonText}>Sign out</Text>
          </Pressable>
        }
      />
      <ScrollView contentContainerStyle={styles.body}>
        {farmCan(owner.farm, 'staff.manage') ? (
          <Tile
            en="Workers"
            hi="कर्मचारी"
            note="Farm code, add workers, reset PINs"
            icon="account-group"
            onPress={() => router.push('/workers')}
            testID="open-workers"
          />
        ) : null}
        {farmCan(owner.farm, 'harvests') || farmCan(owner.farm, 'reports') ? (
          <Tile
            en="Harvests"
            hi="तुड़ाई"
            note="Kilograms by crop, add a harvest"
            icon="basket"
            onPress={() => router.push('/harvests')}
            testID="open-harvests"
          />
        ) : null}
        {farmCan(owner.farm, 'reports') ? (
          <Tile
            en="Reports"
            hi="रिपोर्ट"
            note="Labour hours by worker, work, field"
            icon="chart-bar"
            onPress={() => router.push('/reports')}
            testID="open-reports"
          />
        ) : null}
        {farmCan(owner.farm, 'people.manage') ? (
          <Tile
            en="People"
            hi="लोग"
            note="Invite Admins and Managers, choose what each can do"
            icon="account-key"
            onPress={() => router.push('/people')}
            testID="open-people"
          />
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 14 },
  headerButton: {
    minHeight: TOUCH,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    backgroundColor: colors.primaryDark,
  },
  headerButtonText: { color: colors.onPrimary, fontSize: 15, fontWeight: '700' },
});
