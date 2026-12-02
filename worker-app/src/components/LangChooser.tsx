import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { LANG_OPTIONS, useLang } from '../lib/lang';
import { TOUCH, colors, radius } from './theme';
import { Tap } from './ui';

/** Language for worker screens on this phone: हिन्दी, English or both. */
export function LangChooser() {
  const { lang, setLang } = useLang();
  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>भाषा · Language</Text>
      <View style={styles.row}>
        {LANG_OPTIONS.map((o) => {
          const on = o.value === lang;
          return (
            <Tap
              key={o.value}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => void setLang(o.value)}
              style={[styles.chip, on && styles.chipOn]}
            >
              <Text style={[styles.chipText, on && styles.chipTextOn]}>{o.label}</Text>
            </Tap>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  label: { fontSize: 13, color: colors.muted },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: TOUCH,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    justifyContent: 'center',
  },
  chipOn: { borderColor: colors.primary, backgroundColor: colors.primaryTint },
  chipText: { fontSize: 15, color: colors.text },
  chipTextOn: { color: colors.primary, fontWeight: '700' },
});
