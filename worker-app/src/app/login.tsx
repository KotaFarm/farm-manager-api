import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { LangChooser } from '../components/LangChooser';
import { PinPad } from '../components/PinPad';
import { PhoneCodeEntry } from '../components/PhoneCodeEntry';
import { phoneCodesEnabled } from '../lib/config';
import { codeByBrowser } from '../lib/phoneCode';
import type { CodeRequest } from '../lib/types';
import { Banner, Header, Heading, Screen, Tap, TextLink } from '../components/ui';
import { TOUCH, colors, radius } from '../components/theme';
import { ApiError, api } from '../lib/api';
import { introAfterSignIn } from '../lib/intro';
import { forgetPinLength, pinLengthFor, rememberPinLength } from '../lib/pinLength';
import { bi, useLang } from '../lib/lang';
import { useSession } from '../lib/session';

/** Tap your name (big tiles with initials), then type your PIN on the number pad. */
export default function LoginScreen() {
  const router = useRouter();
  useLang();
  const { ready, device, setDevice, setSession } = useSession();
  const [workerId, setWorkerId] = useState<string | null>(null);
  const [autoLength, setAutoLength] = useState<number | undefined>(undefined);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** A sign-in code by SMS was asked for (web: the code is typed here). */
  const [codeAsk, setCodeAsk] = useState<CodeRequest | null>(null);

  // Wait for the saved phone setup: a reload lands here directly.
  if (!ready) return null;
  if (!device) return <Redirect href="/setup" />;
  const farmDevice = device;
  const picked = farmDevice.workers.find((w) => w.id === workerId);

  async function logIn(value: string) {
    const id = workerId as string;
    setBusy(true);
    setError(null);
    try {
      const session = await api.login(farmDevice.joinCode, id, value);
      await Promise.all([setSession(session), rememberPinLength(id, value.length), introAfterSignIn('worker')]);
      setPin('');
      router.replace('/home');
    } catch (e) {
      setError((e as ApiError).message);
      setPin('');
      // A refused PIN of the remembered length: the PIN may have changed (e.g. 4 → 6 digits).
      if (autoLength && (e as ApiError).status === 401) {
        setAutoLength(undefined);
        await forgetPinLength(id);
      }
    } finally {
      setBusy(false);
    }
  }

  /** Sign-in code by SMS instead of the PIN (Firebase texts the number the owner saved). */
  async function askCode() {
    const id = workerId as string;
    setBusy(true);
    setError(null);
    try {
      const ask = await api.sendCode(farmDevice.joinCode, id);
      if (Platform.OS === 'web') {
        setCodeAsk(ask);
        setBusy(false);
        return;
      }
      const token = await codeByBrowser(ask.phone);
      if (token) await codeLogIn(token);
      else setBusy(false);
    } catch (e) {
      setError((e as ApiError).message);
      setBusy(false);
    }
  }

  async function codeLogIn(idToken: string) {
    const session = await api.codeLogin(farmDevice.joinCode, workerId as string, idToken);
    await Promise.all([setSession(session), introAfterSignIn('worker')]);
    router.replace('/home');
  }

  function pick(id: string | null) {
    setWorkerId(id);
    setCodeAsk(null);
    setAutoLength(undefined);
    if (id) void pinLengthFor(id).then(setAutoLength);
    setPin('');
    setError(null);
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
      <Header farm={farmDevice.farm.name} title={picked ? bi(`Hello, ${picked.name}`, `नमस्ते, ${picked.name}`) : bi('Who are you?', 'आप कौन हैं?')} />
      <ScrollView contentContainerStyle={styles.body}>
        {picked ? (
          <View style={styles.pinBlock}>
            <View style={styles.pickedRow}>
              <View style={[styles.initial, styles.initialOn]}>
                <Text style={styles.initialTextOn}>{initials(picked.name)}</Text>
              </View>
              <Text style={styles.pickedName}>{picked.name}</Text>
              <TextLink label={bi('Not you?', 'आप नहीं?')} onPress={() => pick(null)} />
            </View>
            {codeAsk ? (
              <PhoneCodeEntry phone={codeAsk.phone} sentTo={codeAsk.sentTo} onToken={codeLogIn} onCancel={() => setCodeAsk(null)} />
            ) : (
              <>
                <Heading en="Your PIN" hi="अपना पिन" />
                <PinPad value={pin} onChange={setPin} onDone={(v) => void logIn(v)} autoLength={autoLength} busy={busy} />
                {phoneCodesEnabled() && picked.phoneEnd ? (
                  <TextLink
                    label={bi(`Forgot PIN? Get a code by SMS (${picked.phoneEnd})`, `पिन भूल गए? SMS से कोड पाएँ (${picked.phoneEnd})`)}
                    icon="lock-reset"
                    onPress={() => void askCode()}
                  />
                ) : null}
              </>
            )}
          </View>
        ) : (
          <>
            <Heading en="Tap your name" hi="अपना नाम चुनें" />
            <View style={styles.names}>
              {farmDevice.workers.map((w) => (
                <Tap key={w.id} accessibilityRole="button" accessibilityLabel={w.name} onPress={() => pick(w.id)} style={styles.name}>
                  <View style={styles.initial}>
                    <Text style={styles.initialText}>{initials(w.name)}</Text>
                  </View>
                  <Text numberOfLines={2} style={styles.nameText}>
                    {w.name}
                  </Text>
                </Tap>
              ))}
              {farmDevice.workers.length === 0 ? (
                <Text style={styles.muted}>{bi('No workers yet. Ask the owner to add you, then tap “Refresh names”.', 'अभी कोई कर्मचारी नहीं। मालिक से आपको जोड़ने को कहें, फिर “नाम दोबारा लाएँ” दबाएँ।')}</Text>
              ) : null}
            </View>
          </>
        )}

        {error ? <Banner tone="error">{error}</Banner> : null}

        {picked ? null : (
          <View style={styles.links}>
            <TextLink label={bi('Refresh names', 'नाम दोबारा लाएँ')} icon="sync" onPress={refreshWorkers} />
            <TextLink label={bi('Use another farm code', 'दूसरा फ़ार्म कोड')} onPress={changeFarm} />
            <TextLink label={bi('Sign in with Google instead', 'Google से लॉग इन')} icon="google" onPress={() => router.replace('/start')} />
            <LangChooser />
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}

/** "Ramesh Kumar" → "RK", "Sita" → "S". */
function initials(name: string): string {
  const parts = name.replace(/\(.*?\)/g, '').trim().split(/\s+/).filter(Boolean);
  return parts
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 14 },
  names: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  name: {
    width: '31%',
    minHeight: 104,
    padding: 8,
    gap: 6,
    borderRadius: radius.lg,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initial: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.primaryTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initialOn: { backgroundColor: colors.primary },
  initialText: { fontSize: 18, fontWeight: '800', color: colors.primary },
  initialTextOn: { fontSize: 18, fontWeight: '800', color: colors.onPrimary },
  nameText: { fontSize: 16, fontWeight: '600', color: colors.text, textAlign: 'center' },
  pickedRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: TOUCH },
  pickedName: { flex: 1, fontSize: 20, fontWeight: '700', color: colors.text },
  muted: { color: colors.muted, fontSize: 14 },
  pinBlock: { gap: 12 },
  links: { gap: 4, marginTop: 8 },
});
