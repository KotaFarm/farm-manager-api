import { useEffect } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { PaperProvider } from 'react-native-paper';
import { CrashScreen } from '../components/CrashScreen';
import { FarmIcons } from '../components/FarmIcons';
import { paperThemes } from '../components/theme';
import { startErrorReporting } from '../lib/errors';
import { LangProvider } from '../lib/lang';
import { OwnerProvider } from '../lib/owner';
import { SessionProvider } from '../lib/session';

/** Paper draws its icons with the same icon set as the rest of the app. */
export const paperSettings = {
  icon: (props: { name: string; size: number; color?: string }) => <FarmIcons {...props} name={props.name as never} />,
};

/** A crashed screen shows a friendly page with "Try again", never a blank screen. */
export { CrashScreen as ErrorBoundary };

export default function RootLayout() {
  useEffect(() => {
    void startErrorReporting();
  }, []);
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
