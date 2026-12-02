import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import { reportError } from '../lib/errors';
import { TOUCH, colors } from './theme';

/**
 * Shown instead of a blank screen when a screen crashes (Expo Router's
 * ErrorBoundary, exported from `_layout.tsx`). Saved work is safe: the
 * outbox lives on the phone. Sends the error to Sentry when it is set up.
 */
export function CrashScreen({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  useEffect(() => {
    void reportError(error);
  }, [error]);
  return (
    <View style={styles.page} testID="crash-screen">
      <Text style={styles.title}>Something went wrong</Text>
      <Text style={styles.title}>कुछ गड़बड़ हो गई</Text>
      <Text style={styles.body}>Your saved work is safe on this phone. · आपका सेव किया काम इस फ़ोन में सुरक्षित है।</Text>
      <Button mode="contained" onPress={() => void retry()} buttonColor={colors.primary} textColor={colors.onPrimary} contentStyle={styles.button} accessibilityLabel="Try again">
        Try again · फिर से कोशिश करें
      </Button>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12, backgroundColor: colors.ground },
  title: { fontSize: 20, fontWeight: '700', color: colors.text, textAlign: 'center' },
  body: { fontSize: 16, color: colors.muted, textAlign: 'center' },
  button: { minHeight: TOUCH },
});
