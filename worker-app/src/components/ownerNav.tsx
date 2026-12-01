import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActivityIndicator, BottomNavigation, FAB, Icon, TouchableRipple } from 'react-native-paper';
import { useOwner } from '../lib/owner';
import { addActions, ownerTabs, type NavLink, type OwnerTab } from '../lib/ownerNav';
import { sinceLabel } from '../lib/records/format';
import { Segmented } from './records';
import { TOUCH, ownerColors as c } from './theme';

/** The owner's bottom tab bar: Today · Field · Sales · Team (each only if allowed). */
export function OwnerNav(props: { tab: OwnerTab }) {
  const router = useRouter();
  const { farm } = useOwner();
  const insets = useSafeAreaInsets();
  const tabs = ownerTabs(farm);
  const routes = tabs.map((t) => ({ key: t.key, title: t.label, focusedIcon: t.icon, accessibilityLabel: t.label, testID: `tab-${t.key}` }));
  return (
    <BottomNavigation.Bar
      navigationState={{
        index: Math.max(
          0,
          tabs.findIndex((t) => t.key === props.tab),
        ),
        routes,
      }}
      onTabPress={({ route }) => {
        if (route.key !== props.tab) router.replace(tabs.find((t) => t.key === route.key)!.path as never);
      }}
      safeAreaInsets={{ bottom: insets.bottom }}
      activeColor={c.primary}
      inactiveColor={c.muted}
      activeIndicatorStyle={{ backgroundColor: c.primaryTint }}
      style={styles.bar}
      testID="owner-tabs"
    />
  );
}

/** Switch between the screens of one tab (Harvests · Plantings · Trees). Hidden when there is only one. */
export function SectionTabs(props: { sections: NavLink[]; current: string }) {
  const router = useRouter();
  if (props.sections.length < 2) return null;
  return (
    <Segmented
      options={props.sections.map((s) => ({ value: s.key, en: s.label }))}
      value={props.current}
      onChange={(key) => {
        if (key !== props.current) router.replace(props.sections.find((s) => s.key === key)!.path as never);
      }}
    />
  );
}

/** "+ Add" on the Today tab: one button that opens a short menu of what this person may add. */
export function AddMenu() {
  const router = useRouter();
  const { farm } = useOwner();
  const [open, setOpen] = useState(false);
  const actions = addActions(farm);
  if (!actions.length) return null;
  return (
    <FAB.Group
      open={open}
      visible
      icon={open ? 'close' : 'plus'}
      label={open ? undefined : 'Add'}
      accessibilityLabel={open ? 'Close add menu' : 'Add'}
      testID="add-menu"
      color={c.onPrimary}
      fabStyle={styles.fab}
      backdropColor="rgba(10,15,40,0.45)"
      onStateChange={({ open: o }) => setOpen(o)}
      actions={actions.map((a) => ({
        icon: a.icon,
        label: a.label,
        testID: `add-${a.key}`,
        color: c.primary,
        style: styles.action,
        onPress: () => router.push(a.path as never),
      }))}
    />
  );
}

/** A round "+" for adding on a list tab (New sale, New planting…). */
export function AddFab(props: { label: string; onPress: () => void; testID?: string }) {
  return (
    <FAB
      icon="plus"
      label={props.label}
      accessibilityLabel={props.label}
      testID={props.testID}
      color={c.onPrimary}
      onPress={props.onPress}
      style={[styles.fab, styles.fabCorner]}
    />
  );
}

/**
 * Small saved / sending / offline sign for the header, in place of the old
 * sync bar. Tap to send and refresh now.
 */
export function SyncDot(props: { syncing: boolean; waiting: number; refused: number; online: boolean; syncedAt: string | null; onPress: () => void }) {
  let icon = 'check-circle';
  let color = '#9BE3B0';
  let text = props.syncedAt ? `All saved, updated ${sinceLabel(props.syncedAt)}` : 'Loading';
  if (props.refused) {
    icon = 'alert-circle';
    color = c.badgeBg;
    text = `${props.refused} not accepted`;
  } else if (props.waiting) {
    icon = props.online ? 'cloud-upload-outline' : 'cloud-off-outline';
    color = c.badgeBg;
    text = `${props.waiting} waiting to send`;
  } else if (!props.online) {
    icon = 'cloud-off-outline';
    color = c.badgeBg;
    text = 'Offline, showing saved copy';
  }
  return (
    <TouchableRipple
      accessibilityRole="button"
      accessibilityLabel={`${text}. Tap to refresh`}
      testID="sync-dot"
      onPress={props.onPress}
      borderless
      style={styles.dot}
    >
      <View>{props.syncing ? <ActivityIndicator size={18} color={c.onPrimary} /> : <Icon source={icon} size={20} color={color} />}</View>
    </TouchableRipple>
  );
}

const styles = StyleSheet.create({
  bar: { backgroundColor: c.surface, borderTopWidth: 1, borderTopColor: c.border },
  fab: { backgroundColor: c.primary },
  fabCorner: { position: 'absolute', right: 16, bottom: 16 },
  action: { backgroundColor: c.primaryTint },
  dot: { width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, alignItems: 'center', justifyContent: 'center' },
});
