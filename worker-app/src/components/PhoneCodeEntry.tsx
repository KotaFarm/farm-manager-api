import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { PinPad } from './PinPad';
import { Banner, Heading, TextLink } from './ui';
import { colors } from './theme';
import { codeErrorMessage, sendPhoneCode } from '../lib/phoneCode';
import { bi } from '../lib/lang';

/** Digits in a code Firebase texts. */
export const CODE_DIGITS = 6;

/**
 * Web only: Firebase texts a code to `phone`, the worker types it on the
 * number pad, and `onToken` gets Firebase's ID token (the login screen
 * trades it for a login; the /phone-code page sends it back to the phone app).
 */
export function PhoneCodeEntry(props: {
  phone: string;
  sentTo: string;
  onToken: (idToken: string) => Promise<void>;
  onCancel: () => void;
}) {
  const confirm = useRef<((code: string) => Promise<string>) | null>(null);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);

  /** Ask Firebase to text the code (state changes only once it answers). */
  function send() {
    return sendPhoneCode(props.phone)
      .then(
        (check) => {
          confirm.current = check;
          setSent(true);
        },
        (e: unknown) => setError(codeErrorMessage(e)),
      )
      .finally(() => setBusy(false));
  }

  function retry() {
    setBusy(true);
    setError(null);
    void send();
  }

  useEffect(() => {
    void send();
    // Sent once, when shown.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function check(value: string) {
    setBusy(true);
    setError(null);
    try {
      const token = await (confirm.current as (code: string) => Promise<string>)(value);
      await props.onToken(token);
    } catch (e) {
      setError((e as { code?: string }).code ? codeErrorMessage(e) : (e as Error).message);
      setCode('');
      setBusy(false);
    }
  }

  return (
    <View style={styles.block}>
      <Heading en="Code from SMS" hi="SMS वाला कोड" />
      <Text style={styles.muted}>
        {sent
          ? bi(`Sent to ${props.sentTo}. Type the ${CODE_DIGITS} digits.`, `${props.sentTo} पर भेजा। ${CODE_DIGITS} अंक लिखें।`)
          : bi(`Sending a code to ${props.sentTo}…`, `${props.sentTo} पर कोड भेज रहे हैं…`)}
      </Text>
      {sent ? <PinPad value={code} onChange={setCode} onDone={(v) => void check(v)} autoLength={CODE_DIGITS} busy={busy} /> : null}
      {error ? <Banner tone="error">{error}</Banner> : null}
      {!sent && !busy ? <TextLink label={bi('Try again', 'फिर से भेजें')} icon="sync" onPress={retry} /> : null}
      <TextLink label={bi('Use my PIN instead', 'पिन से लॉग इन')} onPress={props.onCancel} />
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: 12 },
  muted: { color: colors.muted, fontSize: 15 },
});
