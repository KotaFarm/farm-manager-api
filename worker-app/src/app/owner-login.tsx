import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { Banner, Button, Header, Screen } from '../components/ui';
import { ownerColors as colors } from '../components/theme';
import { useOwner } from '../lib/owner';

/** Owner / Manager sign-in with Google. Reachable from the start screen and the worker screens. */
export default function OwnerLoginScreen() {
  const router = useRouter();
  const owner = useOwner();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (owner.farm) return <Redirect href="/owner" />;
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

  async function signIn() {
    setBusy(true);
    setError(null);
    try {
      if (await owner.signIn()) router.replace('/owner');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen mode="owner">
      <Header badge="Owner" title="Owner / Manager sign in" subtitle="मालिक / मैनेजर लॉग इन" onBack={leave} />
      <View style={styles.body}>
        <Text style={styles.text}>Sign in with the Google account the farm invited. You can add workers, see the farm code, harvests and reports.</Text>
        <Text style={styles.textHi}>फ़ार्म से जुड़े Google खाते से लॉग इन करें।</Text>
        {error ? <Banner tone="error">{error}</Banner> : null}
        {owner.enabled ? (
          <Button label="Sign in with Google" icon="google" onPress={signIn} busy={busy} />
        ) : (
          <Banner tone="warn">Owner sign-in is not set up in this version of the app.</Banner>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 14 },
  text: { fontSize: 15, color: colors.text },
  textHi: { fontSize: 14, color: colors.muted },
});
