import { useRouter } from 'expo-router';
import { createContext, useCallback, useContext, useMemo, useState, type ComponentProps, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActivityIndicator, BottomNavigation, FAB, Icon, TouchableRipple } from 'react-native-paper';
import { useOwner } from '../lib/owner';
import { addGroups, ownerTabs, type AddGroup, type NavLink, type OwnerTab } from '../lib/ownerNav';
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

/**
 * "+ Add", the same on every owner tab (Today, Harvest, Money, Field, More):
 * one button that opens a sheet of everything this person may add, in short
 * groups of big tiles (`addGroups`). Gagan, Dec 2026: the old floating menu's
 * labels were hard to read and the + did different things on different tabs.
 * `here` lets a screen handle a choice itself (the Sales screen opens its own
 * new-sale form instead of opening Sales again).
 */
export function AddMenu(props: { here?: Partial<Record<string, () => void>> }) {
  const router = useRouter();
  const { farm } = useOwner();
  const [open, setOpen] = useState(false);
  const { compact } = useContext(FabScroll);
  const groups = addGroups(farm);
  if (!groups.length) return null;
  const close = () => setOpen(false);
  function pick(key: string, path: string) {
    close();
    const own = props.here?.[key];
    if (own) own();
    else router.push(path as never);
  }
  return (
    <>
      <FAB
        icon="plus"
        label={compact ? undefined : 'Add'}
        accessibilityLabel="Add"
        testID="add-menu"
        color={c.onPrimary}
        onPress={() => setOpen(true)}
        style={[styles.fab, styles.fabCorner]}
      />
      <AddSheet groups={groups} open={open} onClose={close} onPick={pick} />
    </>
  );
}

/** The "+ Add" sheet itself: a title, then each group's big tiles. */
export function AddSheet(props: { groups: AddGroup[]; open: boolean; onClose: () => void; onPick: (key: string, path: string) => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={props.open} transparent animationType="slide" onRequestClose={props.onClose} statusBarTranslucent>
      <Pressable style={styles.shade} onPress={props.onClose} accessibilityRole="button" accessibilityLabel="Close add menu" testID="add-menu-shade" />
      <View style={[styles.sheet, { paddingBottom: 16 + insets.bottom }]} testID="add-sheet">
        <View style={styles.sheetHead}>
          <Text style={styles.sheetTitle} accessibilityRole="header">
            What do you want to add?
          </Text>
          <TouchableRipple onPress={props.onClose} accessibilityRole="button" accessibilityLabel="Close" style={styles.close} borderless>
            <Icon source="close" size={24} color={c.muted} />
          </TouchableRipple>
        </View>
        {props.groups.map((g) => (
          <View key={g.key} style={styles.addGroup}>
            <Text style={styles.addGroupTitle}>{g.title}</Text>
            <View style={styles.tiles}>
              {g.links.map((a) => (
                <TouchableRipple
                  key={a.key}
                  onPress={() => props.onPick(a.key, a.path)}
                  accessibilityRole="button"
                  accessibilityLabel={a.label}
                  testID={`add-${a.key}`}
                  style={styles.tile}
                  borderless
                >
                  <View style={styles.tileInner}>
                    <Icon source={a.icon} size={28} color={c.primary} />
                    <Text style={styles.tileText} numberOfLines={2}>
                      {a.label}
                    </Text>
                  </View>
                </TouchableRipple>
              ))}
            </View>
          </View>
        ))}
      </View>
    </Modal>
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
  shade: { flex: 1, backgroundColor: 'rgba(10,15,40,0.55)' },
  sheet: {
    backgroundColor: c.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 16,
    paddingTop: 8,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4 },
  sheetTitle: { fontSize: 19, fontWeight: '700', color: c.text },
  close: { width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, alignItems: 'center', justifyContent: 'center' },
  addGroup: { marginTop: 10 },
  addGroupTitle: { fontSize: 13, fontWeight: '700', color: c.muted, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 6 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexBasis: '30%', flexGrow: 0, flexShrink: 1, minWidth: 96, borderRadius: radius.md, backgroundColor: c.ground },
  tileInner: { alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 14, paddingHorizontal: 4, minHeight: 84 },
  tileText: { fontSize: 15, fontWeight: '700', color: c.text, textAlign: 'center' },
  dot: { minWidth: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, alignItems: 'center', justifyContent: 'center' },
  dotWide: { paddingHorizontal: 10 },
  dotRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dotText: { fontSize: 13, fontWeight: '700' },
});
