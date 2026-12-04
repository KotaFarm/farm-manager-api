import { useEffect, type ReactNode } from 'react';
import { Text } from 'react-native';

/** Stand-in for expo-router in screen tests. */
export const router = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  canGoBack: jest.fn(() => true),
};
export const useRouter = () => router;
export function Redirect({ href }: { href: string }) {
  return <Text>{`redirect:${href}`}</Text>;
}
export function Stack(_: { screenOptions?: object; children?: ReactNode }) {
  return <Text>stack</Text>;
}
/** Runs like a mount effect (the screen is "focused" once). */
export function useFocusEffect(effect: () => void) {
  useEffect(effect, [effect]);
}
/** Route params for screen tests (e.g. /tree/[id]). */
export const params: Record<string, string> = {};
export const useLocalSearchParams = () => params;
/** The current route's segments (UsageTracker names screens with them). */
export const segments: string[] = [];
export const useSegments = () => segments;
