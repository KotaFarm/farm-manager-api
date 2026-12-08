import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from 'react-native-paper';
import { Banner, Button, FARM_NAME, FARM_NAME_HI, Screen } from '../components/ui';
import { colors } from '../components/theme';
import { useOwner } from '../lib/owner';
import { useSession } from '../lib/session';
import { useAfterSignIn } from '../lib/useSignIn';
import { DEFAULT_FARM } from '../lib/config';

const LOGO = require('../../assets/logo-mark.png');

/**
 * The one sign-in screen. Google for everyone (the account decides:
 * owners, managers and viewers get the owner screens, workers their home);
 * name + PIN below it for workers without Google or on a shared phone (the
 * default farm needs no farm code; other farms type theirs once).
 * Someone already signed in on this phone goes straight to their home.
 */
export default function StartScreen() {
  const router = useRouter();
  const owner = useOwner();
  const { session } = useSession();
  const afterSignIn = useAfterSignIn();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Workers of the default farm go straight to their names; other farms type their code first.
  const pinRoute = DEFAULT_FARM ? '/login' : '/setup';
  // Built without Google sign-in: there is only one way in.
  if (!owner.enabled) return <Redirect href={pinRoute} />;
  if (owner.farm) return <Redirect href="/owner" />;
  if (session) return <Redirect href="/home" />;

  async function google() {
    setBusy(true);
    setError(null);
    try {
      const result = await owner.signIn();
      if (result) await afterSignIn(result);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={[styles.hero, { paddingTop: 32 + insets.top }]}>
          <View style={styles.logoWrap}>
            <Image source={LOGO} style={styles.logo} accessibilityIgnoresInvertColors />
          </View>
          <Text testID="brand" variant="headlineSmall" style={styles.farm}>
            {FARM_NAME}
          </Text>
          <Text style={styles.farmHi}>{FARM_NAME_HI}</Text>
        </View>

        <View style={styles.body}>
          <Text variant="titleMedium" style={styles.question}>
            Sign in · लॉग इन करें
          </Text>
          {error ? <Banner tone="error">{error}</Banner> : null}
          <Button label="Sign in with Google" icon="google" onPress={google} busy={busy} testID="google-sign-in" />
          <Text style={styles.help}>Owners, managers and workers with Google · Google वाले सभी</Text>
          <View style={styles.or}>
            <View style={styles.line} />
            <Text style={styles.orText}>or · या</Text>
            <View style={styles.line} />
          </View>
          <Button
            label={DEFAULT_FARM ? 'Sign in with PIN' : 'Use farm code and PIN'}
            icon="key-variant"
            variant="secondary"
            onPress={() => router.push(pinRoute)}
            testID="use-pin"
          />
          <Text style={styles.help}>{DEFAULT_FARM ? 'Workers without Google · पिन से' : 'Workers without Google · फ़ार्म कोड और पिन से'}</Text>
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1 },
  hero: {
    backgroundColor: colors.primary,
    alignItems: 'center',
    paddingBottom: 40,
    paddingHorizontal: 16,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
  },
  logoWrap: { width: 88, height: 88, borderRadius: 44, backgroundColor: colors.primaryDark, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  logo: { width: 56, height: 56 },
  farm: { color: colors.onPrimary, fontWeight: '800', textAlign: 'center' },
  farmHi: { color: colors.primaryTint, fontSize: 15, marginTop: 2 },
  body: { padding: 16, gap: 14, marginTop: 8 },
  question: { color: colors.text, fontWeight: '700', textAlign: 'center', marginBottom: 4 },
  help: { fontSize: 13, color: colors.muted, textAlign: 'center', marginTop: -6 },
  or: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 6 },
  line: { flex: 1, height: 1, backgroundColor: colors.border },
  orText: { fontSize: 14, color: colors.muted },
});
