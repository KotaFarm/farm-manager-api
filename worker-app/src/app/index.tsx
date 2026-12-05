import { Redirect } from 'expo-router';
import { View } from 'react-native';
import { ActivityIndicator } from 'react-native-paper';
import { colors } from '../components/theme';
import { useOwner } from '../lib/owner';
import { useSession } from '../lib/session';

/** Start: "View as Worker" preview → worker home; owner signed in → owner home; worker signed in → home; phone set up → PIN login; else the sign-in screen. */
export default function Index() {
  const { ready, device, session } = useSession();
  const owner = useOwner();
  if (!ready || !owner.ready) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ground }}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }
  // An Owner viewing the app as a worker goes to that worker's home.
  if (owner.viewAs?.role === 'worker') return <Redirect href="/home" />;
  if (owner.farm) return <Redirect href="/owner" />;
  if (session) return <Redirect href="/home" />;
  if (device) return <Redirect href="/login" />;
  return <Redirect href="/start" />;
}
