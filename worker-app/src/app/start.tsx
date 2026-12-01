import { Redirect, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { Header, Screen, Tile } from '../components/ui';
import { ModeProvider, colors } from '../components/theme';
import { useOwner } from '../lib/owner';

/** First screen on a new phone: worker (farm code + PIN) or owner (Google)? */
export default function StartScreen() {
  const router = useRouter();
  const owner = useOwner();
  // Built without owner sign-in: there is only one way in.
  if (!owner.enabled) return <Redirect href="/setup" />;

  return (
    <Screen>
      <Header home={false} title="Welcome · स्वागत है" subtitle="Who are you? · आप कौन हैं?" />
      <View style={styles.body}>
        <Tile
          en="Worker"
          hi="कर्मचारी"
          note="Farm code, your name and PIN"
          icon="account-hard-hat"
          onPress={() => router.push('/setup')}
          testID="choose-worker"
        />
        <ModeProvider value="owner">
          <Tile
            en="Owner / Manager"
            hi="मालिक / मैनेजर"
            note="Sign in with Google"
            icon="shield-account"
            onPress={() => router.push('/owner-login')}
            testID="choose-owner"
          />
        </ModeProvider>
        <Text style={styles.help}>Not sure? Workers pick Worker. · पता नहीं? कर्मचारी चुनें।</Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16 },
  help: { fontSize: 14, color: colors.muted, textAlign: 'center' },
});
