import { StyleSheet, View } from 'react-native';
import { Icon, Text } from 'react-native-paper';
import { Segmented } from './records';
import { Tap, TextField } from './ui';
import { ownerColors as colors, radius } from './theme';
import type { AreaUnit } from '../lib/types';

const UNITS = [
  { value: 'acre', en: 'Acres' },
  { value: 'hectare', en: 'Hectares' },
];

/** Farm area: a number box and Acres / Hectares. */
export function AreaInput(props: {
  value: string;
  onChange: (text: string) => void;
  unit: AreaUnit;
  onUnit: (unit: AreaUnit) => void;
  invalid: boolean;
}) {
  return (
    <View style={styles.gap}>
      <TextField
        label="Area (optional)"
        accessibilityLabel="Farm area"
        placeholder="e.g. 4.5"
        keyboardType="decimal-pad"
        value={props.value}
        onChangeText={props.onChange}
        maxLength={12}
      />
      <Segmented options={UNITS} value={props.unit} onChange={(v) => props.onUnit(v as AreaUnit)} />
      {props.invalid ? <Text style={styles.bad}>Type the area as a number, e.g. 4.5</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: 8 },
  bad: { fontSize: 14, color: colors.errorText },
  off: { opacity: 0.7 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 60,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rowText: { flex: 1, gap: 2 },
  name: { fontSize: 18, fontWeight: '700', color: colors.text },
  muted: { fontSize: 14, color: colors.muted },
});

/** One slim row on the Fields and Work types lists: name, one line under it, tap to open. */
export function SetupRow(props: { id: string; name: string; sub: string; active: boolean; onPress: () => void }) {
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={`${props.name}, ${props.sub}`}
      testID={props.id}
      onPress={props.onPress}
      style={[styles.row, !props.active && styles.off]}
    >
      <View style={styles.rowText}>
        <Text style={styles.name}>{props.name}</Text>
        <Text style={styles.muted}>{props.sub}</Text>
      </View>
      <Icon source="chevron-right" size={22} color={colors.muted} />
    </Tap>
  );
}
