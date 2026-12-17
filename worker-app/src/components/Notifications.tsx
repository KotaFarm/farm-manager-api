import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { List, Surface, Switch, Text } from 'react-native-paper';
import { ownerColors as c, radius } from './theme';
import { Banner, Button } from './ui';
import { useOwner } from '../lib/owner';
import { farmCan } from '../lib/permissions';
import {
  getsNotifications,
  onNotificationOpen,
  openPhoneSettings,
  pushPermission,
  pushSupported,
  registerPush,
  savedPush,
  setPushTopic,
  type PushPermission,
  type PushTopic,
} from '../lib/push';
import type { MemberFarm, PushPrefs } from '../lib/types';

/** Tapping a notification opens its screen (Harvest, or that sale). */
export function useOpenFromNotification(): void {
  useEffect(() => onNotificationOpen((path) => router.push(path as never)), []);
}

/**
 * Registers this phone for notifications once an Owner or Manager is
 * signed in (asks the phone's permission the first time). Quiet on
 * failure: no signal just means it tries again on the next open.
 */
export function PushSetup() {
  const { farm, token } = useOwner();
  const farmId = farm?.id;
  const wanted = getsNotifications(farm);
  useEffect(() => {
    if (!pushSupported || !farmId || !wanted) return;
    void (async () => {
      try {
        await registerPush(await token(), true);
      } catch {
        // offline or refused: tried again next time the app opens
      }
    })();
  }, [farmId, wanted, token]);
  return null;
}

const TOPICS: { topic: PushTopic; label: string; note: string; needs: 'field:write' | 'sales:write' }[] = [
  { topic: 'harvests', label: 'New harvests', note: 'When someone else adds a harvest', needs: 'field:write' },
  { topic: 'sales', label: 'New sales', note: 'When someone else adds a sale', needs: 'sales:write' },
  { topic: 'expenses', label: 'Expenses', note: 'When someone else adds, changes or deletes an expense', needs: 'sales:write' },
];

/** More → Notifications: this phone's switches for harvests, sales and expenses (Owners and Managers, phones only). */
export function NotificationSwitches(props: { farm: MemberFarm; token: () => Promise<string> }) {
  const [permission, setPermission] = useState<PushPermission | null>(null);
  const [prefs, setPrefs] = useState<PushPrefs | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown = pushSupported && getsNotifications(props.farm);

  useEffect(() => {
    if (!shown) return;
    void Promise.all([pushPermission(), savedPush()]).then(([p, saved]) => {
      setPermission(p);
      setPrefs(saved);
    });
  }, [shown]);

  if (!shown || permission === null) return null;

  async function run(work: () => Promise<PushPrefs | null>) {
    setBusy(true);
    setError(null);
    try {
      const next = await work();
      setPrefs(next);
      setPermission(await pushPermission());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  const topics = TOPICS.filter((t) => farmCan(props.farm, t.needs));
  return (
    <View style={styles.group} testID="notifications">
      <Text style={styles.title}>Notifications</Text>
      {permission === 'blocked' ? (
        <>
          <Banner tone="info">Notifications are off for Kovana Farm in this phone’s settings.</Banner>
          <Button label="Open phone settings" variant="secondary" onPress={() => void openPhoneSettings()} />
        </>
      ) : prefs ? (
        <Surface elevation={1} style={styles.list}>
          {topics.map((t, i) => (
            <List.Item
              key={t.topic}
              title={t.label}
              description={t.note}
              titleStyle={styles.itemTitle}
              style={[styles.item, i > 0 && styles.divider]}
              right={() => (
                <Switch
                  testID={`notify-${t.topic}`}
                  accessibilityLabel={t.label}
                  value={prefs[t.topic] !== false}
                  disabled={busy}
                  color={c.primary}
                  onValueChange={(on) => void run(async () => setPushTopic(await props.token(), t.topic, on))}
                />
              )}
            />
          ))}
        </Surface>
      ) : (
        <Button
          label="Turn on notifications"
          variant="secondary"
          busy={busy}
          onPress={() => void run(async () => registerPush(await props.token(), true))}
        />
      )}
      {error ? <Banner tone="error">{error}</Banner> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 8 },
  title: { fontSize: 13, fontWeight: '700', color: c.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  list: { borderRadius: radius.lg, backgroundColor: c.surface, overflow: 'hidden' },
  item: { minHeight: 64, justifyContent: 'center' },
  divider: { borderTopWidth: 1, borderTopColor: c.border },
  itemTitle: { fontWeight: '700', color: c.text },
});
