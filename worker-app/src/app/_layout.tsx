import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { OwnerProvider } from '../lib/owner';
import { SessionProvider } from '../lib/session';

export default function RootLayout() {
  return (
    <SessionProvider>
      <OwnerProvider>
        <StatusBar style="light" />
        <Stack screenOptions={{ headerShown: false }} />
      </OwnerProvider>
    </SessionProvider>
  );
}
