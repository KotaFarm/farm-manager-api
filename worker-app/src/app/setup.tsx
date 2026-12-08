import { bi, biParts, useLang } from '../lib/lang';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { Banner, Button, Header, Screen, TextField, TextLink } from '../components/ui';
import { colors } from '../components/theme';
import { ApiError, api } from '../lib/api';
import { useSession } from '../lib/session';

/**
 * Another farm's phone setup (press and hold "Tap your name" on the names screen): type
 * the farm code its owner gave you. The default farm (Kovana) needs no code.
 */
export default function SetupScreen() {
  const router = useRouter();
  useLang();
  const { setDevice } = useSession();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function connect() {
    setBusy(true);
    setError(null);
    try {
      const joinCode = code.trim();
      const { farm, workers } = await api.deviceSetup({ joinCode });
      await setDevice({ joinCode, farm, workers });
      router.replace('/login');
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  const title = biParts('Set up this phone', 'फ़ोन सेट करें');
  const intro = biParts('Enter the farm code from the owner. You only do this once on each phone.', 'मालिक से मिला फ़ार्म कोड डालें। हर फ़ोन पर यह एक ही बार करना है।');
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/start'));

  return (
    <Screen>
      <Header badge={bi('Worker', 'कर्मचारी')} title={title.main} subtitle={title.second} onBack={leave} />
      <View style={styles.body}>
        <Text style={styles.text}>{intro.main}</Text>
        {intro.second ? <Text style={styles.textHi}>{intro.second}</Text> : null}
        <TextField
          label={bi('Farm code', 'फ़ार्म कोड')}
          accessibilityLabel="Farm code"
          autoCapitalize="characters"
          autoCorrect={false}
          placeholder="ABCD-EFGH"
          value={code}
          onChangeText={setCode}
        />
        {error ? <Banner tone="error">{error}</Banner> : null}
        <Button label={bi('Connect', 'जोड़ें')} icon="check" onPress={connect} busy={busy} disabled={code.trim().length < 4} />
        <View style={styles.owner}>
          <TextLink label={bi('Sign in with Google instead', 'Google से लॉग इन')} icon="google" onPress={() => router.replace('/start')} />
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 14 },
  owner: { marginTop: 18, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border },
  text: { fontSize: 15, color: colors.text },
  textHi: { fontSize: 14, color: colors.muted },
});
