import type { ComponentProps, ReactNode } from 'react';
import { Image, StyleSheet, View, useWindowDimensions } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import {
  Button as PaperButton,
  Checkbox,
  Icon,
  IconButton,
  Surface,
  Text,
  TextInput,
  ThemeProvider,
  TouchableRipple,
} from 'react-native-paper';
import { useRouter } from 'expo-router';
import type { OwnerTab } from '../lib/ownerNav';
import { OwnerNav } from './ownerNav';
import { MAX_WIDTH, ModeProvider, TOUCH, paperThemes, palettes, radius, useMode, usePalette, type Mode } from './theme';

export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

/** The farm's name, shown on every screen and in the app title. */
export const FARM_NAME = 'Kovana Natural Farm';
export const FARM_NAME_HI = 'कोवाना नेचुरल फ़ार्म';

/**
 * One side of the app (worker green or owner indigo) for everything inside:
 * our own components read it with usePalette(), Paper's from its theme.
 */
export function ModeScope({ mode, children }: { mode: Mode; children: ReactNode }) {
  return (
    <ModeProvider value={mode}>
      <ThemeProvider theme={paperThemes[mode]}>{children}</ThemeProvider>
    </ModeProvider>
  );
}

/**
 * Header bar (green for workers, indigo for owners). The top strip carries
 * the logo, the farm's name and a Home button; below it come an optional
 * back button, a mode label such as "Owner mode", the title and subtitle.
 * Home goes to the owner home in owner mode, else to the start screen,
 * which sends a worker to their home. Pass home={false} on a home screen.
 * It runs up behind the phone's status bar / notch.
 */
export function Header(props: {
  title: string;
  subtitle?: string;
  badge?: string;
  onBack?: () => void;
  right?: ReactNode;
  home?: boolean;
  /** The signed-in farm's name; Kovana Natural Farm until one is known. */
  farm?: string;
}) {
  const p = usePalette();
  const mode = useMode();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  if (mode === 'owner') {
    // Owner screens: one slim row. The bottom tabs replace the Home button.
    return (
      <Surface elevation={2} style={[styles.headerSlim, { backgroundColor: p.primary, paddingTop: 6 + insets.top }]}>
        {props.onBack ? (
          <IconButton accessibilityLabel="Back" icon="chevron-left" size={28} iconColor={p.onPrimary} onPress={props.onBack} style={styles.back} />
        ) : (
          <Image source={LOGO} style={styles.logoSlim} accessibilityIgnoresInvertColors />
        )}
        <View style={styles.headerText}>
          <Text variant="titleLarge" style={[styles.title, { color: p.onPrimary }]} numberOfLines={1}>
            {props.title}
          </Text>
          {props.subtitle ? (
            <Text variant="bodySmall" style={[styles.subtitle, { color: p.onPrimary }]} numberOfLines={1}>
              {props.subtitle}
            </Text>
          ) : null}
        </View>
        {props.badge ? (
          <Text testID="mode-badge" style={[styles.badge, styles.badgeSlim, { backgroundColor: p.badgeBg, color: p.badgeText }]}>
            {props.badge}
          </Text>
        ) : null}
        {props.right}
      </Surface>
    );
  }
  return (
    <Surface elevation={2} style={[styles.header, { backgroundColor: p.primary, paddingTop: 8 + insets.top }]}>
      <View style={styles.brand}>
        <Image source={LOGO} style={styles.logo} accessibilityIgnoresInvertColors />
        <Text testID="brand" variant="labelLarge" style={[styles.brandText, { color: p.onPrimary }]} numberOfLines={1}>
          {props.farm ?? FARM_NAME}
        </Text>
        {props.home === false ? null : <HeaderButton label="Home" icon="home" onPress={() => router.replace('/')} />}
      </View>
      <View style={styles.headerRow}>
        {props.onBack ? (
          <IconButton accessibilityLabel="Back" icon="chevron-left" size={28} iconColor={p.onPrimary} onPress={props.onBack} style={styles.back} />
        ) : null}
        <View style={styles.headerText}>
          {props.badge ? (
            <Text testID="mode-badge" style={[styles.badge, { backgroundColor: p.badgeBg, color: p.badgeText }]}>
              {props.badge}
            </Text>
          ) : null}
          <Text variant="titleLarge" style={[styles.title, { color: p.onPrimary }]} numberOfLines={2}>
            {props.title}
          </Text>
          {props.subtitle ? (
            <Text variant="bodySmall" style={[styles.subtitle, { color: p.onPrimary }]} numberOfLines={1}>
              {props.subtitle}
            </Text>
          ) : null}
        </View>
        {props.right}
      </View>
    </Surface>
  );
}

/** A small pill button for the header bar (Home, Sign out). */
export function HeaderButton(props: { label: string; onPress: () => void; icon?: IconName }) {
  const p = usePalette();
  return (
    <PaperButton
      mode="contained"
      compact
      accessibilityLabel={props.label}
      icon={props.icon}
      buttonColor={p.primaryDark}
      textColor={p.onPrimary}
      onPress={props.onPress}
      style={styles.headerButton}
      contentStyle={styles.headerButtonContent}
      labelStyle={styles.headerButtonLabel}
    >
      {props.label}
    </PaperButton>
  );
}

const LOGO = require('../../assets/logo-mark.png');

/**
 * Full-height page. `mode` picks the worker (green) or owner (indigo)
 * colours for everything inside. On tablets and desktop browsers the app
 * stays a phone-width column in the middle of the page.
 */
export function Screen({ children, mode = 'worker', tab, fab }: { children: ReactNode; mode?: Mode; tab?: OwnerTab; fab?: ReactNode }) {
  const p = palettes[mode];
  const wide = useWindowDimensions().width > MAX_WIDTH;
  return (
    <ModeScope mode={mode}>
      <View testID="page" style={[styles.page, { backgroundColor: wide ? p.gutter : p.ground }]}>
        <SafeAreaView
          testID="screen"
          style={[styles.screen, { backgroundColor: p.ground }, wide && { ...styles.screenWide, borderColor: p.border }]}
          edges={['bottom', 'left', 'right']}
        >
          <View style={styles.page}>
            {children}
            {fab}
          </View>
          {tab ? <OwnerNav tab={tab} /> : null}
        </SafeAreaView>
      </View>
    </ModeScope>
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
  return (
    <PaperButton
      mode={primary ? 'contained' : 'outlined'}
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      disabled={props.disabled || props.busy}
      loading={props.busy}
      onPress={props.onPress}
      testID={props.testID}
      icon={props.busy ? undefined : props.icon}
      buttonColor={primary ? p.primary : p.surface}
      textColor={primary ? p.onPrimary : p.primary}
      style={[styles.button, !primary && { borderColor: p.primary, borderWidth: 2 }, props.disabled && styles.disabled]}
      contentStyle={styles.buttonContent}
      labelStyle={styles.buttonLabel}
    >
      {props.label}
    </PaperButton>
  );
}

/** A short notice: info (green), warning (amber) or error (red). */
export function Banner(props: { tone: 'info' | 'warn' | 'error'; children: ReactNode; testID?: string }) {
  const p = usePalette();
  const tone = {
    info: {
      backgroundColor: p.primaryTint,
      color: p.primaryDark,
      icon: 'information-outline' as const,
    },
    warn: {
      backgroundColor: p.warnBg,
      color: p.warnText,
      icon: 'alert-outline' as const,
    },
    error: {
      backgroundColor: '#FDE8E8',
      color: p.errorText,
      icon: 'alert-circle-outline' as const,
    },
  }[props.tone];
  return (
    <Surface elevation={0} accessible accessibilityRole="alert" testID={props.testID} style={[styles.banner, { backgroundColor: tone.backgroundColor }]}>
      <Icon source={tone.icon} size={20} color={tone.color} />
      <Text style={[styles.bannerText, { color: tone.color }]}>{props.children}</Text>
    </Surface>
  );
}

/** Section heading in English · Hindi. */
export function Heading(props: { en: string; hi?: string }) {
  const p = usePalette();
  const hi = useMode() === 'owner' ? undefined : props.hi; // owner screens are English only
  return (
    <Text variant="titleSmall" style={[styles.heading, { color: p.text }]}>
      {props.en}
      {hi ? <Text style={[styles.headingHi, { color: p.muted }]}> · {hi}</Text> : null}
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
    <Surface elevation={1} style={[styles.tileCard, { backgroundColor: p.surface, borderColor: p.primary }]}>
      <TouchableRipple
        accessibilityRole="button"
        accessibilityLabel={props.hi ? `${props.en} · ${props.hi}` : props.en}
        onPress={props.onPress}
        testID={props.testID}
        rippleColor={p.primaryTint}
        style={styles.tile}
      >
        <>
          <View style={[styles.tileIcon, { backgroundColor: p.primary }]}>
            <Icon source={props.icon} size={30} color={p.onPrimary} />
          </View>
          <View style={styles.tileText}>
            <Text variant="titleLarge" style={[styles.tileLabel, { color: p.primary }]}>
              {props.en}
            </Text>
            {props.hi ? <Text style={[styles.tileHi, { color: p.text }]}>{props.hi}</Text> : null}
            {props.note ? (
              <Text variant="bodySmall" style={{ color: p.muted }}>
                {props.note}
              </Text>
            ) : null}
          </View>
          <Icon source="chevron-right" size={28} color={p.primary} />
        </>
      </TouchableRipple>
    </Surface>
  );
}

/** A quiet text link (still a full-size touch target), for secondary ways out. */
export function TextLink(props: { label: string; onPress: () => void; icon?: IconName }) {
  const p = usePalette();
  return (
    <PaperButton
      mode="text"
      accessibilityRole="link"
      accessibilityLabel={props.label}
      icon={props.icon}
      textColor={p.primary}
      onPress={props.onPress}
      contentStyle={styles.link}
      labelStyle={styles.linkText}
    >
      {props.label}
    </PaperButton>
  );
}

/** A tick box with an English · Hindi label (a full-size touch target). */
export function CheckBox(props: { en: string; hi: string; checked: boolean; onPress: () => void }) {
  const p = usePalette();
  return (
    <Checkbox.Item
      mode="android"
      position="leading"
      label={useMode() === 'owner' ? props.en : `${props.en} · ${props.hi}`}
      accessibilityLabel={props.en}
      status={props.checked ? 'checked' : 'unchecked'}
      color={p.primary}
      uncheckedColor={p.muted}
      onPress={props.onPress}
      style={styles.check}
      labelStyle={[styles.checkText, { color: p.text }]}
    />
  );
}

/** A labelled text box (Paper outlined input; font 16+ so phone browsers don't zoom). */
export function TextField(
  props: Omit<ComponentProps<typeof TextInput>, 'mode' | 'label'> & {
    /** Shown on the box and read out by screen readers. */
    label: string;
    /** Read out instead of the label (keeps tests and screen readers short). */
    accessibilityLabel?: string;
    big?: boolean;
  },
) {
  const p = usePalette();
  const { big, style, label, accessibilityLabel, ...rest } = props;
  return (
    <TextInput
      mode="outlined"
      label={label}
      accessibilityLabel={accessibilityLabel ?? label}
      outlineColor={p.border}
      activeOutlineColor={p.primary}
      textColor={p.text}
      outlineStyle={styles.inputOutline}
      style={[styles.input, big && styles.inputBig, rest.multiline && styles.inputMulti, style]}
      {...rest}
    />
  );
}

/**
 * Paper's ripple touchable that takes any children, for tappable rows and
 * tiles that aren't plain buttons. Ripples in the current side's colour.
 */
export function Tap({
  children,
  ...rest
}: Omit<ComponentProps<typeof TouchableRipple>, 'children'> & {
  children: ReactNode;
}) {
  const p = usePalette();
  return (
    <TouchableRipple rippleColor={p.primaryTint} {...rest}>
      <>{children}</>
    </TouchableRipple>
  );
}

const styles = StyleSheet.create({
  check: { minHeight: TOUCH, paddingHorizontal: 0, paddingVertical: 4 },
  checkText: { fontSize: 16, textAlign: 'left' },
  tileCard: { borderRadius: radius.lg, borderWidth: 2, overflow: 'hidden' },
  tile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 96,
    padding: 16,
  },
  tileIcon: {
    width: 56,
    height: 56,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileText: { flex: 1, gap: 2 },
  tileLabel: { fontWeight: '800' },
  tileHi: { fontSize: 16, fontWeight: '600' },
  link: { minHeight: TOUCH },
  linkText: {
    fontSize: 15,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  page: { flex: 1 },
  screen: { flex: 1, width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center' },
  screenWide: { borderLeftWidth: 1, borderRightWidth: 1 },
  headerSlim: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 8, paddingRight: 12, paddingBottom: 8 },
  logoSlim: { width: 30, height: 30, marginHorizontal: 8 },
  badgeSlim: { alignSelf: 'center', marginBottom: 0 },
  header: { paddingHorizontal: 12, paddingBottom: 12, gap: 6 },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 4,
  },
  logo: { width: 26, height: 26 },
  brandText: { flex: 1, fontWeight: '800', letterSpacing: 0.4, opacity: 0.95 },
  headerButton: { borderRadius: radius.pill },
  headerButtonContent: { minHeight: TOUCH - 6, paddingHorizontal: 4 },
  headerButtonLabel: { fontSize: 14, fontWeight: '700', marginVertical: 0 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  back: { width: TOUCH, height: TOUCH, margin: 0 },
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
  title: { fontWeight: '700' },
  subtitle: { opacity: 0.9 },
  button: { borderRadius: radius.lg, borderWidth: 0 },
  buttonContent: { minHeight: 54 },
  buttonLabel: { fontSize: 16, fontWeight: '700' },
  disabled: { opacity: 0.6 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  bannerText: { flex: 1, fontSize: 14, fontWeight: '600' },
  heading: { fontWeight: '700' },
  headingHi: { fontWeight: '500' },
  input: { fontSize: 17 },
  inputBig: { fontSize: 24, fontWeight: '700' },
  inputMulti: { minHeight: 88 },
  inputOutline: { borderRadius: radius.md, borderWidth: 2 },
});
