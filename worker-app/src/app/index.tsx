import { Redirect } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { colors } from '../components/theme';
import { useSession } from '../lib/session';

/** Start: set up the phone → log in → home. */
export default function Index() {
  const { ready, device, session } = useSession();
  if (!ready) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ground }}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }
  if (!device) return <Redirect href="/setup" />;
  if (!session) return <Redirect href="/login" />;
  return <Redirect href="/home" />;
}
