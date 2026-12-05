import { useEffect } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { PaperProvider } from 'react-native-paper';
import { UpdateBanner } from '../components/AppUpdate';
import { CrashScreen } from '../components/CrashScreen';
import { PushSetup, useOpenFromNotification } from '../components/Notifications';
import { UsageTracker } from '../components/UsageTracker';
import { FarmIcons } from '../components/FarmIcons';
import { FirstIntro } from '../components/FirstIntro';
import { ViewAsFrame } from '../components/ViewAs';
import { paperThemes } from '../components/theme';
import { useUpdateOnForeground } from '../lib/appUpdates';
import { startErrorReporting } from '../lib/errors';
import { LangProvider } from '../lib/lang';
import { OwnerProvider } from '../lib/owner';
import { TAB_SCREENS } from '../lib/ownerNav';
import { SessionProvider } from '../lib/session';

/** Paper draws its icons with the same icon set as the rest of the app. */
export const paperSettings = {
  icon: (props: { name: string; size: number; color?: string }) => <FarmIcons {...props} name={props.name as never} />,
};

/** Tab screens appear at once; others use the platform's usual transition. */
export function screenOptions({ route }: { route: { name: string } }) {
  return { headerShown: false, animation: TAB_SCREENS.has(route.name) ? ('none' as const) : ('default' as const) };
}

/** A crashed screen shows a friendly page with "Try again", never a blank screen. */
export { CrashScreen as ErrorBoundary };

export default function RootLayout() {
  useEffect(() => {
    void startErrorReporting();
  }, []);
  useUpdateOnForeground();
  useOpenFromNotification();
  return (
    <PaperProvider theme={paperThemes.worker} settings={paperSettings}>
      <LangProvider>
        <SessionProvider>
          <OwnerProvider>
            <StatusBar style="light" />
            <ViewAsFrame>
              <Stack screenOptions={screenOptions} />
            </ViewAsFrame>
            <UpdateBanner />
            <PushSetup />
            <UsageTracker />
            <FirstIntro />
          </OwnerProvider>
        </SessionProvider>
      </LangProvider>
    </PaperProvider>
  );
}
