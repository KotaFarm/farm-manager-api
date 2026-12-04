import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon, List, Surface, Text } from 'react-native-paper';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ownerColors as c, radius } from './theme';
import { Banner, Button, Tap } from './ui';
import { api } from '../lib/api';
import { useOwner, type ViewAs, type ViewAsRole } from '../lib/owner';
import { ROLE_LABELS } from '../lib/permissions';
import type { ManagedWorker } from '../lib/types';

/** The member roles an Owner can preview, in the order the More card lists them. */
const ROLES: ViewAsRole[] = ['manager', 'office', 'viewer'];

/** "Manager", "Admin", "Viewer", or "Ramesh (Worker)". */
export function viewAsLabel(v: ViewAs): string {
  return v.role === 'worker' ? `${v.session.worker.name} (Worker)` : ROLE_LABELS[v.role].en;
}

/**
 * Wraps every screen. During a "View as" preview it shows a strip at the
 * top of every screen ("Viewing as Manager · nothing is saved") with Exit,
 * and moves the screens below it. The tree is the same with or without a
 * preview, so starting or ending one never resets navigation.
 */
export function ViewAsFrame({ children }: { children: ReactNode }) {
  const owner = useOwner();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const v = owner.viewAs;

  function exit() {
    owner.stopViewAs();
    router.replace('/more');
  }

  return (
    <View style={styles.frame}>
      {v ? (
        <View testID="view-as-banner" accessibilityRole="alert" style={[styles.strip, { paddingTop: insets.top + 6 }]}>
          <Icon source="eye" size={20} color={STRIP_TEXT} />
          <Text style={styles.stripText} numberOfLines={2}>
            {`Viewing as ${viewAsLabel(v)} · nothing is saved`}
          </Text>
          <Tap accessibilityRole="button" accessibilityLabel="Exit preview" testID="view-as-exit" onPress={exit} style={styles.exit}>
            <Text style={styles.exitText}>Exit</Text>
          </Tap>
        </View>
      ) : null}
      {/* The strip already covers the status bar, so screens below it start at the top. */}
      <SafeAreaInsetsContext.Provider value={v ? { ...insets, top: 0 } : insets}>
        <View style={styles.frame}>{children}</View>
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}

/**
 * More → View as (Owners only): see the app as a Manager, Admin, Viewer or
 * one of the workers, for testing. The Owner's role never changes and
 * nothing is saved while previewing.
 */
export function ViewAsCard() {
  const owner = useOwner();
  const router = useRouter();
  const [workers, setWorkers] = useState<ManagedWorker[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!owner.canViewAs || !owner.farm) return null;
  const farmId = owner.farm.id;
  const v = owner.viewAs;

  function asRole(role: ViewAsRole) {
    owner.viewAsRole(role);
    router.replace('/owner');
  }

  async function pickWorker() {
    setError(null);
    setBusy('worker');
    try {
      const list = await api.workers(await owner.token(), farmId);
      setWorkers(list.filter((w) => w.active));
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(null);
  }

  async function asWorker(w: ManagedWorker) {
    setError(null);
    setBusy(w.id);
    try {
      await owner.viewAsWorker(w.id);
      router.replace('/home');
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }

  function back() {
    owner.stopViewAs();
    setWorkers(null);
  }

  return (
    <Surface elevation={1} style={styles.card} testID="view-as">
      <Text style={styles.title}>View as</Text>
      <Text style={styles.note}>
        See the app as someone else, for testing. Your own role stays Owner and nothing is saved while you look.
      </Text>
      <View style={styles.row}>
        {ROLES.map((role) => (
          <Chip key={role} label={ROLE_LABELS[role].en} on={v?.role === role} onPress={() => asRole(role)} />
        ))}
        <Chip label="Worker" on={v?.role === 'worker'} onPress={() => void pickWorker()} />
      </View>
      {busy === 'worker' ? <Text style={styles.note}>Loading workers…</Text> : null}
      {workers ? (
        workers.length ? (
          <View testID="view-as-workers">
            {workers.map((w) => (
              <List.Item
                key={w.id}
                title={w.name}
                accessibilityRole="button"
                accessibilityLabel={`View as ${w.name}`}
                onPress={() => void asWorker(w)}
                disabled={busy !== null}
                left={(lp) => <List.Icon {...lp} icon="account-check" color={c.primary} />}
                style={styles.worker}
              />
            ))}
          </View>
        ) : (
          <Text style={styles.note}>No workers yet. Add one on Workers first.</Text>
        )
      ) : null}
      {error ? <Banner tone="error">{error}</Banner> : null}
      {v ? <Button label="Back to Owner" icon="close" variant="secondary" onPress={back} /> : null}
    </Surface>
  );
}

function Chip(props: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={`View as ${props.label}`}
      accessibilityState={{ selected: props.on }}
      onPress={props.onPress}
      style={[styles.chip, props.on && styles.chipOn]}
    >
      <Text style={[styles.chipText, props.on && styles.chipTextOn]}>{props.label}</Text>
    </Tap>
  );
}

/** Amber, like the Owner / Manager chip: plainly not the normal app. */
const STRIP_BG = '#F4B400';
const STRIP_TEXT = '#3B2A00';

const styles = StyleSheet.create({
  frame: { flex: 1 },
  strip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingBottom: 8,
    backgroundColor: STRIP_BG,
  },
  stripText: { flex: 1, fontSize: 14, fontWeight: '700', color: STRIP_TEXT },
  exit: { minHeight: 36, paddingHorizontal: 14, justifyContent: 'center', borderRadius: radius.lg, backgroundColor: STRIP_TEXT },
  exitText: { fontWeight: '700', color: STRIP_BG },
  card: { gap: 10, padding: 16, borderRadius: radius.lg, backgroundColor: c.surface },
  title: { fontSize: 13, fontWeight: '700', color: c.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  note: { fontSize: 13, color: c.muted },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 40, paddingHorizontal: 14, justifyContent: 'center', borderRadius: radius.lg, borderWidth: 2, borderColor: c.primary },
  chipOn: { backgroundColor: c.primary },
  chipText: { fontWeight: '700', color: c.primary },
  chipTextOn: { color: c.onPrimary },
  worker: { minHeight: 52, justifyContent: 'center' },
});
