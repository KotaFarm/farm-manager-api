import { StyleSheet, View } from 'react-native';
import { ActivityIndicator, Icon, Text } from 'react-native-paper';
import { TOUCH, colors, radius } from './theme';
import { Tap } from './ui';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'back', '0', 'done'] as const;

/**
 * Big on-screen number pad for the PIN, like UPI apps: no phone keyboard
 * covering the screen. Dots show how many digits are in. When the phone
 * knows this worker's PIN length (`autoLength`), the last digit logs in by
 * itself. Otherwise it shows 6 dots (new PINs are 6 digits) and the 6th
 * digit logs in by itself; ✓ logs in an old 4-5 digit PIN.
 */
export function PinPad(props: {
  value: string;
  onChange: (pin: string) => void;
  onDone: (pin: string) => void;
  autoLength?: number;
  busy?: boolean;
  max?: number;
}) {
  const max = props.max ?? 6;
  const slots = props.autoLength ?? max;
  const auto = props.autoLength ?? max;

  function press(key: (typeof KEYS)[number]) {
    if (props.busy) return;
    if (key === 'back') return props.onChange(props.value.slice(0, -1));
    if (key === 'done') return props.onDone(props.value); // the key is off below 4 digits
    if (props.value.length >= max) return;
    const next = props.value + key;
    props.onChange(next);
    if (next.length === auto) props.onDone(next);
  }

  return (
    <View style={styles.wrap}>
      <View style={styles.dots} accessible accessibilityLabel={`PIN, ${props.value.length} digits entered`} testID="pin-dots">
        {Array.from({ length: slots }, (_, i) => (
          <View key={i} style={[styles.dot, i < props.value.length && styles.dotOn]} />
        ))}
        {props.busy ? <ActivityIndicator color={colors.primary} style={styles.spinner} /> : null}
      </View>
      <View style={styles.grid}>
        {KEYS.map((k) => {
          const disabled = k === 'done' && props.value.length < 4;
          const label = k === 'back' ? 'Delete' : k === 'done' ? 'Log in' : k;
          return (
            <Tap
              key={k}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ disabled }}
              disabled={disabled}
              onPress={() => press(k)}
              style={[styles.key, k === 'done' && styles.keyDone, disabled && styles.keyOff]}
            >
              {k === 'back' ? (
                <Text style={styles.keyText}>⌫</Text>
              ) : k === 'done' ? (
                <Icon source="check" size={30} color={colors.onPrimary} />
              ) : (
                <Text style={styles.keyText}>{k}</Text>
              )}
            </Tap>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 16, alignItems: 'center' },
  dots: { flexDirection: 'row', gap: 14, alignItems: 'center', minHeight: 28 },
  dot: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: colors.primary },
  dotOn: { backgroundColor: colors.primary },
  spinner: { marginLeft: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', width: '100%', maxWidth: 340, gap: 10, justifyContent: 'center' },
  key: {
    width: '30%',
    minHeight: TOUCH + 18,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyDone: { backgroundColor: colors.primary, borderColor: colors.primary },
  keyOff: { opacity: 0.4 },
  keyText: { fontSize: 26, fontWeight: '700', color: colors.text },
});
