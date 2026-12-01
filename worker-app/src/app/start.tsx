import { Redirect, useRouter } from 'expo-router';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from 'react-native-paper';
import { FARM_NAME, FARM_NAME_HI, ModeScope, Screen, Tile } from '../components/ui';
import { colors } from '../components/theme';
import { useOwner } from '../lib/owner';
import { useSession } from '../lib/session';

const LOGO = require('../../assets/logo-mark.png');

/**
 * First screen on a new phone: worker (farm code + PIN) or owner (Google)?
 * Someone already signed in on this phone goes straight to their home.
 */
export default function StartScreen() {
  const router = useRouter();
  const owner = useOwner();
  const { session } = useSession();
  const insets = useSafeAreaInsets();
  // Built without owner sign-in: there is only one way in.
  if (!owner.enabled) return <Redirect href="/setup" />;
  if (owner.farm) return <Redirect href="/owner" />;
  if (session) return <Redirect href="/home" />;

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
            Who is using this phone?
          </Text>
          <Text style={styles.questionHi}>यह फ़ोन कौन चला रहा है?</Text>
          <Tile
            en="Worker"
            hi="कर्मचारी"
            note="Farm code, your name and PIN"
            icon="account-hard-hat"
            onPress={() => router.push('/setup')}
            testID="choose-worker"
          />
          <ModeScope mode="owner">
            <Tile
              en="Owner / Manager"
              hi="मालिक / मैनेजर"
              note="Sign in with Google"
              icon="shield-account"
              onPress={() => router.push('/owner-login')}
              testID="choose-owner"
            />
          </ModeScope>
          <Text style={styles.help}>Not sure? Pick Worker. · पता नहीं? कर्मचारी चुनें।</Text>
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
  question: { color: colors.text, fontWeight: '700', textAlign: 'center' },
  questionHi: { color: colors.muted, fontSize: 15, textAlign: 'center', marginTop: -10, marginBottom: 4 },
  help: { fontSize: 14, color: colors.muted, textAlign: 'center' },
});
