import type { ComponentProps, ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { MAX_WIDTH, ModeProvider, TOUCH, palettes, radius, usePalette, type Mode } from './theme';

export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

/**
 * Header bar (green for workers, indigo for owners) with a title, an
 * optional subtitle, a back button and a mode label such as "Owner mode".
 * It runs up behind the phone's status bar / notch.
 */
export function Header(props: { title: string; subtitle?: string; badge?: string; onBack?: () => void; right?: ReactNode }) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, { backgroundColor: p.primary, paddingTop: 12 + insets.top }]}>
      {props.onBack ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={props.onBack} style={styles.back}>
          <MaterialCommunityIcons name="chevron-left" size={28} color={p.onPrimary} />
        </Pressable>
      ) : null}
      <View style={styles.headerText}>
        {props.badge ? (
          <Text testID="mode-badge" style={[styles.badge, { backgroundColor: p.badgeBg, color: p.badgeText }]}>
            {props.badge}
          </Text>
        ) : null}
        <Text style={[styles.title, { color: p.onPrimary }]} numberOfLines={2}>
          {props.title}
        </Text>
        {props.subtitle ? (
          <Text style={[styles.subtitle, { color: p.onPrimary }]} numberOfLines={1}>
            {props.subtitle}
          </Text>
        ) : null}
      </View>
      {props.right}
    </View>
  );
}

/**
 * Full-height page. `mode` picks the worker (green) or owner (indigo)
 * colours for everything inside. On tablets and desktop browsers the app
 * stays a phone-width column in the middle of the page.
 */
export function Screen({ children, mode = 'worker' }: { children: ReactNode; mode?: Mode }) {
  const p = palettes[mode];
  const wide = useWindowDimensions().width > MAX_WIDTH;
  return (
    <ModeProvider value={mode}>
      <View testID="page" style={[styles.page, { backgroundColor: wide ? p.gutter : p.ground }]}>
        <SafeAreaView
          testID="screen"
          style={[styles.screen, { backgroundColor: p.ground }, wide && { ...styles.screenWide, borderColor: p.border }]}
          edges={['bottom', 'left', 'right']}
        >
          {children}
        </SafeAreaView>
      </View>
    </ModeProvider>
  );
}

export function Button(props: {
  label: string;
  /** What screen readers (and tests) call it, when the visible label is short. */
  accessibilityLabel?: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary';
  icon?: IconName;
  disabled?: boolean;
  busy?: boolean;
  testID?: string;
}) {
  const p = usePalette();
  const primary = (props.variant ?? 'primary') === 'primary';
  const fg = primary ? p.onPrimary : p.primary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      accessibilityState={{ disabled: !!props.disabled, busy: !!props.busy }}
      disabled={props.disabled || props.busy}
      onPress={props.onPress}
      testID={props.testID}
      style={[
        styles.button,
        primary ? { backgroundColor: p.primary } : { ...styles.buttonSecondary, backgroundColor: p.surface, borderColor: p.primary },
        props.disabled && styles.disabled,
      ]}
    >
      {props.busy ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {props.icon ? <MaterialCommunityIcons name={props.icon} size={22} color={fg} /> : null}
          <Text style={[styles.buttonLabel, { color: fg }]}>{props.label}</Text>
        </>
      )}
    </Pressable>
  );
}

/** A short notice: info (green), warning (amber) or error (red). */
export function Banner(props: { tone: 'info' | 'warn' | 'error'; children: ReactNode; testID?: string }) {
  const p = usePalette();
  const tone = {
    info: { backgroundColor: p.primaryTint, color: p.primaryDark },
    warn: { backgroundColor: p.warnBg, color: p.warnText },
    error: { backgroundColor: '#FDE8E8', color: p.errorText },
  }[props.tone];
  return (
    <View accessible accessibilityRole="alert" testID={props.testID} style={[styles.banner, { backgroundColor: tone.backgroundColor }]}>
      <Text style={[styles.bannerText, { color: tone.color }]}>{props.children}</Text>
    </View>
  );
}

/** Section heading in English · Hindi. */
export function Heading(props: { en: string; hi?: string }) {
  const p = usePalette();
  return (
    <Text style={[styles.heading, { color: p.text }]}>
      {props.en}
      {props.hi ? <Text style={[styles.headingHi, { color: p.muted }]}> · {props.hi}</Text> : null}
    </Text>
  );
}

/**
 * A big tappable card with an icon and an English · Hindi label, for
 * choosing where to go (start screen, owner home).
 */
export function Tile(props: { en: string; hi?: string; note?: string; icon: IconName; onPress: () => void; testID?: string }) {
  const p = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.hi ? `${props.en} · ${props.hi}` : props.en}
      onPress={props.onPress}
      testID={props.testID}
      style={[styles.tile, { backgroundColor: p.surface, borderColor: p.primary }]}
    >
      <View style={[styles.tileIcon, { backgroundColor: p.primary }]}>
        <MaterialCommunityIcons name={props.icon} size={30} color={p.onPrimary} />
      </View>
      <View style={styles.tileText}>
        <Text style={[styles.tileLabel, { color: p.primary }]}>{props.en}</Text>
        {props.hi ? <Text style={[styles.tileHi, { color: p.text }]}>{props.hi}</Text> : null}
        {props.note ? <Text style={[styles.tileNote, { color: p.muted }]}>{props.note}</Text> : null}
      </View>
      <MaterialCommunityIcons name="chevron-right" size={28} color={p.primary} />
    </Pressable>
  );
}

/** A quiet text link (still a full-size touch target), for secondary ways out. */
export function TextLink(props: { label: string; onPress: () => void; icon?: IconName }) {
  const p = usePalette();
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={props.label} onPress={props.onPress} style={styles.link}>
      {props.icon ? <MaterialCommunityIcons name={props.icon} size={18} color={p.primary} /> : null}
      <Text style={[styles.linkText, { color: p.primary }]}>{props.label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 96,
    padding: 16,
    borderRadius: radius.lg,
    borderWidth: 2,
  },
  tileIcon: { width: 56, height: 56, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  tileText: { flex: 1, gap: 2 },
  tileLabel: { fontSize: 20, fontWeight: '800' },
  tileHi: { fontSize: 16, fontWeight: '600' },
  tileNote: { fontSize: 13 },
  link: { minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  linkText: { fontSize: 15, fontWeight: '700', textDecorationLine: 'underline' },
  page: { flex: 1 },
  screen: { flex: 1, width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center' },
  screenWide: { borderLeftWidth: 1, borderRightWidth: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 4,
  },
  back: { width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' },
  headerText: { flex: 1, paddingHorizontal: 4, gap: 2 },
  badge: {
    alignSelf: 'flex-start',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    overflow: 'hidden',
    marginBottom: 2,
  },
  title: { fontSize: 20, fontWeight: '700' },
  subtitle: { fontSize: 13, opacity: 0.9 },
  button: {
    minHeight: 54,
    borderRadius: radius.lg,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  buttonSecondary: { borderWidth: 2 },
  buttonLabel: { fontSize: 16, fontWeight: '700' },
  disabled: { opacity: 0.5 },
  banner: { borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 12 },
  bannerText: { fontSize: 14, fontWeight: '600' },
  heading: { fontSize: 15, fontWeight: '700' },
  headingHi: { fontWeight: '500' },
});
