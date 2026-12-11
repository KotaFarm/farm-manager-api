import { useRouter } from 'expo-router';
import { createContext, useCallback, useContext, useMemo, useState, type ComponentProps, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActivityIndicator, BottomNavigation, FAB, Icon, TouchableRipple } from 'react-native-paper';
import { useOwner } from '../lib/owner';
import { addActions, ownerTabs, type NavLink, type OwnerTab } from '../lib/ownerNav';
import { sinceLabel } from '../lib/records/format';
import { Segmented } from './records';
import { TOUCH, ownerColors as c, radius } from './theme';

/** The owner's bottom tab bar: Today · Harvest · Sales · Field · More (each only if allowed). */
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

/** Switch between the screens of one tab (Photos · Trees). Hidden when there is only one. */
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

/**
 * Like most phone apps, the "+ Add" button shows its label at the top of a
 * list and shrinks to a round "+" once the list is scrolled, so it doesn't
 * cover the rows (e.g. the last sale's amount). `Screen` provides this;
 * owner screens scroll with `OwnerScroll`, which reports the position.
 */
const FabScroll = createContext<{ compact: boolean; onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => void }>({
  compact: false,
  onScroll: () => undefined,
});

/** Scrolled further than this (px), the + button drops its label. */
export const FAB_COMPACT_AFTER = 24;

export function FabScrollProvider({ children }: { children: ReactNode }) {
  const [compact, setCompact] = useState(false);
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => setCompact(e.nativeEvent.contentOffset.y > FAB_COMPACT_AFTER), []);
  const value = useMemo(() => ({ compact, onScroll }), [compact, onScroll]);
  return <FabScroll.Provider value={value}>{children}</FabScroll.Provider>;
}

/** A ScrollView that tells the + button when the list has been scrolled. */
export function OwnerScroll(props: ComponentProps<typeof ScrollView>) {
  const { onScroll } = useContext(FabScroll);
  const own = props.onScroll;
  const both = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      onScroll(e);
      own?.(e);
    },
    [onScroll, own],
  );
  return <ScrollView scrollEventThrottle={32} {...props} onScroll={both} />;
}

/** "+ Add" on Today, Field and More: one button that opens a short menu of the daily things this person may add. */
export function AddMenu() {
  const router = useRouter();
  const { farm } = useOwner();
  const [open, setOpen] = useState(false);
  const { compact } = useContext(FabScroll);
  const actions = addActions(farm);
  if (!actions.length) return null;
  return (
    <FAB.Group
      open={open}
      visible
      icon={open ? 'close' : 'plus'}
      label={open || compact ? undefined : 'Add'}
      accessibilityLabel={open ? 'Close add menu' : 'Add'}
      testID="add-menu"
      color={c.onPrimary}
      fabStyle={styles.fab}
      // Paper's MD3 labels are dark text with no background, which all but vanished on this dark
      // backdrop (Gagan, Dec 2026: "the text are barely visible"). Each label is a white pill with
      // large dark text instead, so it reads on any screen behind it.
      backdropColor="rgba(10,15,40,0.6)"
      onStateChange={({ open: o }) => setOpen(o)}
      actions={actions.map((a) => ({
        icon: a.icon,
        label: a.label,
        testID: `add-${a.key}`,
        color: c.primary,
        style: styles.action,
        containerStyle: styles.actionLabel,
        labelStyle: styles.actionLabelText,
        labelTextColor: c.text,
        labelMaxFontSizeMultiplier: 1.6,
        onPress: () => router.push(a.path as never),
      }))}
    />
  );
}

/** A round "+" for adding on a list tab (New sale, New planting…). */
export function AddFab(props: { label: string; onPress: () => void; testID?: string }) {
  const { compact } = useContext(FabScroll);
  return (
    <FAB
      icon="plus"
      label={compact ? undefined : props.label}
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
  // When something isn't right, a short word sits next to the icon so it can be read at a glance.
  let label: string | null = null;
  if (props.refused) {
    icon = 'alert-circle';
    color = c.badgeBg;
    text = `${props.refused} not accepted`;
    label = `${props.refused} not sent`;
  } else if (props.waiting) {
    icon = props.online ? 'cloud-upload-outline' : 'cloud-off-outline';
    color = c.badgeBg;
    text = `${props.waiting} waiting to send`;
    label = `${props.waiting} waiting`;
  } else if (!props.online) {
    icon = 'cloud-off-outline';
    color = c.badgeBg;
    text = 'Offline, showing saved copy';
    label = 'Offline';
  }
  return (
    <TouchableRipple
      accessibilityRole="button"
      accessibilityLabel={`${text}. Tap to refresh`}
      testID="sync-dot"
      onPress={props.onPress}
      borderless
      style={[styles.dot, label ? styles.dotWide : null]}
    >
      <View style={styles.dotRow}>
        {props.syncing ? <ActivityIndicator size={18} color={c.onPrimary} /> : <Icon source={icon} size={20} color={color} />}
        {label ? (
          <Text testID="sync-label" style={[styles.dotText, { color }]} numberOfLines={1}>
            {label}
          </Text>
        ) : null}
      </View>
    </TouchableRipple>
  );
}

const styles = StyleSheet.create({
  bar: { backgroundColor: c.surface, borderTopWidth: 1, borderTopColor: c.border },
  fab: { backgroundColor: c.primary },
  fabCorner: { position: 'absolute', right: 16, bottom: 16 },
  action: { backgroundColor: c.primaryTint },
  actionLabel: {
    backgroundColor: c.surface,
    borderRadius: radius.pill,
    paddingHorizontal: 16,
    paddingVertical: 8,
    elevation: 3,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
  actionLabelText: { fontSize: 17, fontWeight: '700' },
  dot: { minWidth: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, alignItems: 'center', justifyContent: 'center' },
  dotWide: { paddingHorizontal: 10 },
  dotRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dotText: { fontSize: 13, fontWeight: '700' },
});
