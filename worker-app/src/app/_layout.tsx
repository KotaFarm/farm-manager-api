import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { PaperProvider } from 'react-native-paper';
import { FarmIcons } from '../components/FarmIcons';
import { paperThemes } from '../components/theme';
import { LangProvider } from '../lib/lang';
import { OwnerProvider } from '../lib/owner';
import { SessionProvider } from '../lib/session';

/** Paper draws its icons with the same icon set as the rest of the app. */
export const paperSettings = {
  icon: (props: { name: string; size: number; color?: string }) => <FarmIcons {...props} name={props.name as never} />,
};

export default function RootLayout() {
  return (
    <PaperProvider theme={paperThemes.worker} settings={paperSettings}>
      <LangProvider>
        <SessionProvider>
          <OwnerProvider>
            <StatusBar style="light" />
            <Stack screenOptions={{ headerShown: false }} />
          </OwnerProvider>
        </SessionProvider>
      </LangProvider>
    </PaperProvider>
  );
}
