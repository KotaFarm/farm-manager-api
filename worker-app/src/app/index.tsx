import { Redirect } from 'expo-router';
import { View } from 'react-native';
import { ActivityIndicator } from 'react-native-paper';
import { colors } from '../components/theme';
import { useOwner } from '../lib/owner';
import { useSession } from '../lib/session';

/** Start: owner signed in → owner home; new phone → Worker / Owner choice; else log in → home. */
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
  if (owner.farm) return <Redirect href="/owner" />;
  if (!device) return <Redirect href="/start" />;
  if (!session) return <Redirect href="/login" />;
  return <Redirect href="/home" />;
}
