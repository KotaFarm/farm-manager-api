import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Banner, Button, Header, Heading, Screen, TextLink } from '../components/ui';
import { TOUCH, colors, radius } from '../components/theme';
import { ApiError, api } from '../lib/api';
import { useSession } from '../lib/session';

/** Tap your name, type your PIN. */
export default function LoginScreen() {
  const router = useRouter();
  const { device, setDevice, setSession } = useSession();
  const [workerId, setWorkerId] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!device) return <Redirect href="/setup" />;
  const farmDevice = device;

  async function logIn() {
    setBusy(true);
    setError(null);
    try {
      const session = await api.login(farmDevice.joinCode, workerId as string, pin);
      await setSession(session);
      setPin('');
      router.replace('/home');
    } catch (e) {
      setError((e as ApiError).message);
      setPin('');
    } finally {
      setBusy(false);
    }
  }

  /** New workers added by the owner show up after a refresh. */
  async function refreshWorkers() {
    setError(null);
    try {
      const { farm, workers } = await api.deviceSetup(farmDevice.joinCode);
      await setDevice({ joinCode: farmDevice.joinCode, farm, workers });
    } catch (e) {
      setError((e as ApiError).message);
    }
  }

  async function changeFarm() {
    await setDevice(null);
    router.replace('/setup');
  }

  return (
    <Screen>
      <Header home={false} farm={farmDevice.farm.name} title="Who are you? · आप कौन हैं?" />
      <ScrollView contentContainerStyle={styles.body}>
        <Heading en="Tap your name" hi="अपना नाम चुनें" />
        <View style={styles.names}>
          {farmDevice.workers.map((w) => {
            const on = w.id === workerId;
            return (
              <Pressable
                key={w.id}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => {
                  setWorkerId(w.id);
                  setError(null);
                }}
                style={[styles.name, on && styles.nameOn]}
              >
                <Text style={[styles.nameText, on && styles.nameTextOn]}>{w.name}</Text>
              </Pressable>
            );
          })}
          {farmDevice.workers.length === 0 ? (
            <Text style={styles.muted}>No workers yet. Ask the owner to add you, then tap Refresh.</Text>
          ) : null}
        </View>

        {workerId ? (
          <View style={styles.pinBlock}>
            <Heading en="Your PIN" hi="अपना पिन" />
            <TextInput
              accessibilityLabel="PIN"
              keyboardType="number-pad"
              secureTextEntry
              maxLength={6}
              value={pin}
              onChangeText={(t) => setPin(t.replace(/\D/g, ''))}
              style={styles.pin}
            />
            <Button label="Log in · लॉग इन" icon="account" onPress={logIn} busy={busy} disabled={pin.length < 4} />
          </View>
        ) : null}

        {error ? <Banner tone="error">{error}</Banner> : null}

        <View style={styles.links}>
          <Button label="Refresh names" variant="secondary" icon="sync" onPress={refreshWorkers} />
          <Button label="Use another farm code" variant="secondary" onPress={changeFarm} />
          <TextLink label="Owner / Manager login · मालिक लॉग इन" icon="shield-account" onPress={() => router.push('/owner-login')} />
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 14 },
  names: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  name: {
    minHeight: TOUCH + 8,
    paddingHorizontal: 18,
    borderRadius: radius.lg,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    justifyContent: 'center',
  },
  nameOn: { borderColor: colors.primary, backgroundColor: colors.primaryTint },
  nameText: { fontSize: 17, fontWeight: '600', color: colors.text },
  nameTextOn: { color: colors.primary },
  muted: { color: colors.muted, fontSize: 14 },
  pinBlock: { gap: 10 },
  pin: {
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.border,
    borderRadius: radius.md,
    minHeight: 56,
    fontSize: 28,
    letterSpacing: 12,
    textAlign: 'center',
    color: colors.text,
  },
  links: { gap: 10, marginTop: 8 },
});
