import { Redirect } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { View } from 'react-native';
import { Text } from 'react-native-paper';
import { colors } from '../components/theme';

/**
 * Where Google sign-in returns to. On web this page runs in the sign-in
 * popup: it hands the result to the app window and closes. Anywhere else
 * (phones, or opened directly) it just goes to the start screen.
 */
export default function AuthCallback() {
  const result = WebBrowser.maybeCompleteAuthSession();
  if (result.type !== 'success') return <Redirect href="/" />;
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ground }}>
      <Text style={{ color: colors.text, fontSize: 16 }}>Signed in. You can close this window.</Text>
    </View>
  );
}
