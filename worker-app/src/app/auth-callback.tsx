import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { Banner, Button, Header, Screen } from '../components/ui';
import { ownerColors as colors } from '../components/theme';
import { useOwner } from '../lib/owner';

/**
 * Where Google sign-in returns to. On web the whole page went to Google
 * (Safari blocks sign-in popups), so this page finishes the sign-in and
 * opens the owner screens. Anywhere else (phones, or opened directly) it
 * just goes to the start screen.
 */
export default function AuthCallback() {
  const params = useLocalSearchParams<{ code?: string; error_description?: string }>();
  const fromGoogle = Platform.OS === 'web' && !!(params.code || params.error_description);
  const owner = useOwner();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (!fromGoogle || started.current) return;
    started.current = true; // a code works only once
    owner.finishSignIn(window.location.href).then(
      () => router.replace('/owner'),
      (e: unknown) => setError((e as Error).message),
    );
  }, [fromGoogle, owner, router]);

  if (!fromGoogle) return <Redirect href="/" />;
  return (
    <Screen mode="owner">
      <Header badge="Owner" title="Signing in" subtitle="लॉग इन हो रहा है" />
      <View style={styles.body}>
        {error ? (
          <>
            <Banner tone="error">{error}</Banner>
            <Button label="Try again" icon="google" onPress={() => router.replace('/owner-login')} />
          </>
        ) : (
          <View style={styles.wait}>
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.text}>Signing you in…</Text>
          </View>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 14 },
  wait: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  text: { fontSize: 15, color: colors.text },
});
