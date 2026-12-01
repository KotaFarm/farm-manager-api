import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { Banner, Button, Header, Screen } from '../components/ui';
import { colors, radius } from '../components/theme';
import { ApiError, api } from '../lib/api';
import { useOwner } from '../lib/owner';
import { useSession } from '../lib/session';

/** One-time phone setup: type the farm code the owner gave you. */
export default function SetupScreen() {
  const router = useRouter();
  const { setDevice } = useSession();
  const owner = useOwner();
  const [ownerBusy, setOwnerBusy] = useState(false);
  const [ownerError, setOwnerError] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function connect() {
    setBusy(true);
    setError(null);
    try {
      const joinCode = code.trim();
      const { farm, workers } = await api.deviceSetup(joinCode);
      await setDevice({ joinCode, farm, workers });
      router.replace('/login');
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  async function ownerSignIn() {
    setOwnerBusy(true);
    setOwnerError(null);
    try {
      if (await owner.signIn()) router.replace('/workers');
    } catch (e) {
      setOwnerError((e as Error).message);
    } finally {
      setOwnerBusy(false);
    }
  }

  return (
    <Screen>
      <Header title="Set up this phone" subtitle="फ़ोन सेट करें" />
      <View style={styles.body}>
        <Text style={styles.text}>Enter the farm code from the owner. You only do this once on each phone.</Text>
        <Text style={styles.textHi}>मालिक से मिला फ़ार्म कोड डालें।</Text>
        <TextInput
          accessibilityLabel="Farm code"
          autoCapitalize="characters"
          autoCorrect={false}
          placeholder="ABCD-EFGH"
          placeholderTextColor={colors.muted}
          value={code}
          onChangeText={setCode}
          style={styles.input}
        />
        {error ? <Banner tone="error">{error}</Banner> : null}
        <Button label="Connect · जोड़ें" icon="check" onPress={connect} busy={busy} disabled={code.trim().length < 4} />
        {owner.enabled ? (
          <View style={styles.owner}>
            <Text style={styles.text}>Farm owner or manager? Sign in to add workers and see the farm code.</Text>
            {ownerError ? <Banner tone="error">{ownerError}</Banner> : null}
            <Button
              label="Owner sign in with Google"
              icon="google"
              variant="secondary"
              onPress={ownerSignIn}
              busy={ownerBusy}
            />
          </View>
        ) : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 14 },
  owner: { gap: 10, marginTop: 18, paddingTop: 18, borderTopWidth: 1, borderTopColor: colors.border },
  text: { fontSize: 15, color: colors.text },
  textHi: { fontSize: 14, color: colors.muted },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    minHeight: 56,
    fontSize: 22,
    letterSpacing: 3,
    fontWeight: '700',
    color: colors.text,
  },
});
