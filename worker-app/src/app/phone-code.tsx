import { Redirect } from 'expo-router';
import { useState } from 'react';
import { Platform, ScrollView, StyleSheet } from 'react-native';
import { Banner, Header, Screen } from '../components/ui';
import { PhoneCodeEntry } from '../components/PhoneCodeEntry';
import { bi, useLang } from '../lib/lang';

/** The phone app's own address: the only place this page sends a token to. */
export const APP_RETURN = /^farmwork:\/\//;

/** "+919876543210" → "••••3210". */
const lastDigits = (phone: string) => `••••${phone.slice(-4)}`;

/**
 * Web page the phone app opens in a sign-in window (`codeByBrowser`): Firebase
 * texts the code and checks it here, then the page sends Firebase's ID token
 * back to the app (farmwork://phone-code#token=…), which trades it for a
 * login. The number and return address come in the # part, so they never
 * reach a server log. Anywhere else (a phone, a direct visit) it goes to sign-in.
 */
export default function PhoneCodePage() {
  useLang();
  const [hash] = useState(() => new URLSearchParams(Platform.OS === 'web' ? window.location.hash.slice(1) : ''));
  const phone = hash.get('phone') ?? '';
  const back = hash.get('return') ?? '';
  if (!phone.startsWith('+') || !APP_RETURN.test(back)) return <Redirect href="/" />;

  async function sendBack(idToken: string) {
    window.location.assign(`${back}#${new URLSearchParams({ token: idToken })}`);
  }

  return (
    <Screen>
      <Header title={bi('Sign in with a code', 'कोड से लॉग इन')} />
      <ScrollView contentContainerStyle={styles.body}>
        <PhoneCodeEntry
          phone={phone}
          sentTo={lastDigits(phone)}
          onToken={sendBack}
          onCancel={() => window.location.assign(back)}
        />
        <Banner tone="info">{bi('After the code, you go back to the app.', 'कोड के बाद आप ऐप पर लौट जाएँगे।')}</Banner>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 14 },
});
