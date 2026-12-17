import type { ComponentProps, ReactNode } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { type IconName } from './FarmIcons';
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
import { biParts, bi, useLang } from '../lib/lang';
import { FabScrollProvider, OwnerNav } from './ownerNav';
import { SpeakButton } from './SpeakButton';
import { MAX_WIDTH, ModeProvider, TOUCH, paperThemes, palettes, radius, useMode, usePalette, type Mode } from './theme';

export type { IconName };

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
 * Header bar (green for workers, indigo for owners), one slim row. Like most apps, the
 * logo at the top left is a Home button on every screen: it goes to the
 * owner's Today screen in owner mode, else to the start screen, which sends
 * a worker to their home (or to log in). An optional back arrow comes
 * first, then the logo, the title and subtitle, a mode label and `right`.
 * It runs up behind the phone's status bar / notch.
 */
export function Header(props: {
  title: string;
  subtitle?: string;
  badge?: string;
  onBack?: () => void;
  right?: ReactNode;
  /** The signed-in farm's name; Kovana Natural Farm until one is known. */
  farm?: string;
  /** Worker screens: what the 🔊 reads aloud in Hindi (hidden on phones that can't). */
  speak?: string;
}) {
  const p = usePalette();
  const mode = useMode();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const goHome = () => router.replace('/');
  const back = props.onBack ? (
    <IconButton accessibilityLabel="Back" icon="chevron-left" size={28} iconColor={p.onPrimary} onPress={props.onBack} style={styles.back} />
  ) : null;
  const owner = mode === 'owner';
  // Worker screens show the farm's name under the title when there's no subtitle.
  const sub = props.subtitle ?? (owner ? undefined : (props.farm ?? FARM_NAME));
  // One slim row on every screen: back, Home (a house; the logo beside it was one icon too many), title, badge, right.
  // Owner screens have no house (Gagan, Dec 2026): the Today tab is always at the bottom, and forms have Back.
  return (
    <Surface elevation={2} style={[styles.headerSlim, { backgroundColor: p.primary, paddingTop: 6 + insets.top }, owner && !back && styles.headerOwner]}>
      {back}
      {owner ? null : (
        <TouchableRipple accessibilityRole="button" accessibilityLabel="Home" testID="home" onPress={goHome} borderless rippleColor={p.primaryTint} style={styles.homeSlim}>
          <Icon source="home" size={24} color={p.onPrimary} />
        </TouchableRipple>
      )}
      <View style={[styles.headerText, owner && styles.headerTextOwner]}>
        <Text variant="titleLarge" style={[styles.title, { color: p.onPrimary }]} numberOfLines={owner ? 1 : 2}>
          {props.title}
        </Text>
        {sub ? (
          <Text testID={props.subtitle ? undefined : 'brand'} variant="bodySmall" style={[styles.subtitle, { color: p.onPrimary }]} numberOfLines={1}>
            {sub}
          </Text>
        ) : null}
      </View>
      {props.badge ? (
        <Text testID="mode-badge" style={[styles.badge, styles.badgeSlim, { backgroundColor: p.badgeBg, color: p.badgeText }]} numberOfLines={1}>
          {props.badge}
        </Text>
      ) : null}
      {props.speak && !owner ? <SpeakButton text={props.speak} color={p.onPrimary} big label="Read this screen aloud · सुनें" /> : null}
      {props.right}
    </Surface>
  );
}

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
          <FabScrollProvider>
            <View style={styles.page}>
              {children}
              {fab}
            </View>
          </FabScrollProvider>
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
  useLang();
  // Owner screens are English only; worker screens follow the phone's language.
  const owner = useMode() === 'owner';
  const { main, second } = owner ? { main: props.en, second: undefined } : biParts(props.en, props.hi);
  const text = (
    <Text variant="titleSmall" style={[styles.heading, { color: p.text }]}>
      {main}
      {second ? <Text style={[styles.headingHi, { color: p.muted }]}> · {second}</Text> : null}
    </Text>
  );
  // Worker questions have a small 🔊 that says them in Hindi.
  if (owner || !props.hi) return text;
  return (
    <View style={styles.headingRow}>
      {text}
      <SpeakButton text={props.hi} color={p.muted} label={`Hear: ${props.en} · सुनें`} />
    </View>
  );
}

/**
 * A big tappable card with an icon and an English · Hindi label, for
 * choosing where to go (start screen, owner home).
 */
export function Tile(props: { en: string; hi?: string; note?: string; icon: IconName; onPress: () => void; testID?: string }) {
  const p = usePalette();
  useLang();
  const { main, second } = biParts(props.en, props.hi);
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
              {main}
            </Text>
            {second ? <Text style={[styles.tileHi, { color: p.text }]}>{second}</Text> : null}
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
export function TextLink(props: { label: string; onPress: () => void; icon?: IconName; /** Red, for a step that can't be undone. */ danger?: boolean }) {
  const p = usePalette();
  return (
    <PaperButton
      mode="text"
      accessibilityRole="link"
      accessibilityLabel={props.label}
      icon={props.icon}
      textColor={props.danger ? p.errorText : p.primary}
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
      label={useMode() === 'owner' ? props.en : bi(props.en, props.hi)}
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
  headerOwner: { paddingLeft: 16 },
  headerTextOwner: { minHeight: TOUCH, justifyContent: 'center' },
  homeSlim: { minWidth: TOUCH, minHeight: TOUCH, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
  badgeSlim: { alignSelf: 'center', marginBottom: 0 },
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
  headingRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  headingHi: { fontWeight: '500' },
  input: { fontSize: 17 },
  inputBig: { fontSize: 24, fontWeight: '700' },
  inputMulti: { minHeight: 88 },
  inputOutline: { borderRadius: radius.md, borderWidth: 2 },
});
