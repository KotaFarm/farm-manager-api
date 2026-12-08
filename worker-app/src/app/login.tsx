import { Redirect, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { LangChooser } from '../components/LangChooser';
import { PinPad } from '../components/PinPad';
import { PhoneCodeEntry } from '../components/PhoneCodeEntry';
import { DEFAULT_FARM, phoneCodesEnabled } from '../lib/config';
import { codeByBrowser } from '../lib/phoneCode';
import type { CodeRequest } from '../lib/types';
import { Banner, Button, Header, Heading, Screen, Tap, TextField, TextLink } from '../components/ui';
import { TOUCH, colors, radius } from '../components/theme';
import { ApiError, api, deviceKey } from '../lib/api';
import { introAfterSignIn } from '../lib/intro';
import { forgetPinLength, pinLengthFor, rememberPinLength } from '../lib/pinLength';
import { bi, useLang } from '../lib/lang';
import { useSession } from '../lib/session';

/**
 * Tap your name (big tiles with initials), then type your PIN on the number
 * pad. The default farm (Kovana) needs no farm code: a phone with no setup
 * loads its names straight away. There is no visible "other farm" option
 * (Gagan, Dec 2026: there is no other farm yet); pressing and holding "Tap
 * your name" opens the farm code screen, which App Review's demo farm uses.
 */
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
  /** No farm code (open farm): the worker types their own number before a code is sent. */
  const [typingPhone, setTypingPhone] = useState(false);
  const [phone, setPhone] = useState('');
  /** Loading the default farm's names failed (e.g. no signal). */
  const [connectError, setConnectError] = useState<string | null>(null);

  /** Bumped by "Try again" to load the default farm's names once more. */
  const [attempt, setAttempt] = useState(0);

  // A phone with no setup: the default farm's names, no farm code.
  const needsDefault = ready && !device && !!DEFAULT_FARM;
  useEffect(() => {
    if (!needsDefault) return;
    let live = true;
    (async () => {
      try {
        const { farm, workers } = await api.deviceSetup({ farm: DEFAULT_FARM });
        if (live) await setDevice({ farm, workers });
      } catch (e) {
        if (live) setConnectError((e as ApiError).message);
      }
    })();
    return () => {
      live = false;
    };
  }, [needsDefault, attempt, setDevice]);

  async function changeFarm() {
    await setDevice(null);
    router.replace('/setup');
  }

  /** "Tap your name"; press and hold it to type a farm code instead (App Review's demo farm). */
  const namesHeading = (
    <Pressable onLongPress={() => void changeFarm()} delayLongPress={800} testID="farm-code-hold" accessible={false}>
      <Heading en="Tap your name" hi="अपना नाम चुनें" />
    </Pressable>
  );

  // Wait for the saved phone setup: a reload lands here directly.
  if (!ready) return null;
  if (!device) {
    if (!DEFAULT_FARM) return <Redirect href="/setup" />;
    return (
      <Screen>
        <Header title={bi('Who are you?', 'आप कौन हैं?')} />
        <View style={styles.body}>
          {namesHeading}
          {connectError ? (
            <>
              <Banner tone="error">{connectError}</Banner>
              <Button
                label={bi('Try again', 'फिर कोशिश करें')}
                icon="sync"
                onPress={() => {
                  setConnectError(null);
                  setAttempt((n) => n + 1);
                }}
              />
            </>
          ) : (
            <Text style={styles.muted}>{bi('Loading names…', 'नाम आ रहे हैं…')}</Text>
          )}
          <View style={styles.links}>
            <TextLink label={bi('Sign in with Google instead', 'Google से लॉग इन')} icon="google" onPress={() => router.replace('/start')} />
          </View>
        </View>
      </Screen>
    );
  }
  const farmDevice = device;
  const key = deviceKey(farmDevice);
  const picked = farmDevice.workers.find((w) => w.id === workerId);

  async function logIn(value: string) {
    const id = workerId as string;
    setBusy(true);
    setError(null);
    try {
      const session = await api.login(key, id, value);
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
  async function askCode(typed?: string) {
    const id = workerId as string;
    setBusy(true);
    setError(null);
    try {
      const ask = await api.sendCode(key, id, typed);
      setTypingPhone(false);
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
    const session = await api.codeLogin(key, workerId as string, idToken);
    await Promise.all([setSession(session), introAfterSignIn('worker')]);
    router.replace('/home');
  }

  function pick(id: string | null) {
    setWorkerId(id);
    setCodeAsk(null);
    setTypingPhone(false);
    setPhone('');
    setAutoLength(undefined);
    if (id) void pinLengthFor(id).then(setAutoLength);
    setPin('');
    setError(null);
  }

  /** New workers added by the owner show up after a refresh. */
  async function refreshWorkers() {
    setError(null);
    try {
      const { farm, workers } = await api.deviceSetup(key);
      await setDevice({ ...farmDevice, farm, workers });
    } catch (e) {
      setError((e as ApiError).message);
    }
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
                {phoneCodesEnabled() && typingPhone ? (
                  <View style={styles.pinBlock}>
                    <TextField
                      label={bi('Your mobile number', 'आपका मोबाइल नंबर')}
                      accessibilityLabel="Your mobile number"
                      keyboardType="phone-pad"
                      placeholder="98765 43210"
                      value={phone}
                      onChangeText={setPhone}
                    />
                    <Button
                      label={bi('Send code', 'कोड भेजें')}
                      icon="phone"
                      onPress={() => void askCode(phone.trim())}
                      busy={busy}
                      disabled={phone.replace(/\D/g, '').length < 10}
                    />
                  </View>
                ) : phoneCodesEnabled() && picked.phoneEnd ? (
                  <TextLink
                    label={bi(`Forgot PIN? Get a code by SMS (${picked.phoneEnd})`, `पिन भूल गए? SMS से कोड पाएँ (${picked.phoneEnd})`)}
                    icon="lock-reset"
                    onPress={() => void askCode()}
                  />
                ) : phoneCodesEnabled() && picked.sms ? (
                  <TextLink label={bi('Forgot PIN? Get a code by SMS', 'पिन भूल गए? SMS से कोड पाएँ')} icon="lock-reset" onPress={() => setTypingPhone(true)} />
                ) : null}
              </>
            )}
          </View>
        ) : (
          <>
            {namesHeading}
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
