import type { ComponentProps, ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { TOUCH, colors, radius } from './theme';

export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

/** Green header bar with a title, an optional Hindi subtitle and a back button. */
export function Header(props: { title: string; subtitle?: string; onBack?: () => void; right?: ReactNode }) {
  return (
    <View style={styles.header}>
      {props.onBack ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={props.onBack} style={styles.back}>
          <MaterialCommunityIcons name="chevron-left" size={28} color={colors.onPrimary} />
        </Pressable>
      ) : null}
      <View style={styles.headerText}>
        <Text style={styles.title}>{props.title}</Text>
        {props.subtitle ? <Text style={styles.subtitle}>{props.subtitle}</Text> : null}
      </View>
      {props.right}
    </View>
  );
}

/** Full-height page with the farm background. */
export function Screen({ children }: { children: ReactNode }) {
  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      {children}
    </SafeAreaView>
  );
}

export function Button(props: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary';
  icon?: IconName;
  disabled?: boolean;
  busy?: boolean;
  testID?: string;
}) {
  const primary = (props.variant ?? 'primary') === 'primary';
  const fg = primary ? colors.onPrimary : colors.primary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: !!props.disabled, busy: !!props.busy }}
      disabled={props.disabled || props.busy}
      onPress={props.onPress}
      testID={props.testID}
      style={[styles.button, primary ? styles.buttonPrimary : styles.buttonSecondary, props.disabled && styles.disabled]}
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
  const tone = {
    info: { backgroundColor: colors.primaryTint, color: colors.primaryDark },
    warn: { backgroundColor: colors.warnBg, color: colors.warnText },
    error: { backgroundColor: '#FDE8E8', color: colors.errorText },
  }[props.tone];
  return (
    <View accessible accessibilityRole="alert" testID={props.testID} style={[styles.banner, { backgroundColor: tone.backgroundColor }]}>
      <Text style={[styles.bannerText, { color: tone.color }]}>{props.children}</Text>
    </View>
  );
}

/** Section heading in English · Hindi. */
export function Heading(props: { en: string; hi?: string }) {
  return (
    <Text style={styles.heading}>
      {props.en}
      {props.hi ? <Text style={styles.headingHi}> · {props.hi}</Text> : null}
    </Text>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.ground },
  header: {
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 4,
  },
  back: { width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' },
  headerText: { flex: 1, paddingHorizontal: 4 },
  title: { color: colors.onPrimary, fontSize: 20, fontWeight: '700' },
  subtitle: { color: colors.onPrimary, fontSize: 13, opacity: 0.9 },
  button: {
    minHeight: 54,
    borderRadius: radius.lg,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  buttonPrimary: { backgroundColor: colors.primary },
  buttonSecondary: { backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.primary },
  buttonLabel: { fontSize: 16, fontWeight: '700' },
  disabled: { opacity: 0.5 },
  banner: { borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 12 },
  bannerText: { fontSize: 14, fontWeight: '600' },
  heading: { fontSize: 15, fontWeight: '700', color: colors.text },
  headingHi: { fontWeight: '500', color: colors.muted },
});
