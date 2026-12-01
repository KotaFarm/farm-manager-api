import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { AREA_LABELS, READ_ONLY_AREAS, levelOf, withLevel, type Area, type Level } from '../lib/permissions';
import type { Permission } from '../lib/types';
import { TOUCH, radius, usePalette } from './theme';
import { Tap } from './ui';

const CHOICES: { level: Level | null; en: string }[] = [
  { level: null, en: 'None' },
  { level: 'read', en: 'Read' },
  { level: 'write', en: 'Write' },
];

/**
 * One row per area with None / Read / Write, like AWS access levels.
 * Write includes Read; read-only areas (Reports) offer None / Read only.
 */
export function AccessGrid(props: { areas: Area[]; value: Permission[]; onChange: (next: Permission[]) => void }) {
  const p = usePalette();
  return (
    <View style={styles.grid}>
      {props.areas.map((area) => {
        const current = levelOf(props.value, area);
        const label = AREA_LABELS[area];
        const choices = READ_ONLY_AREAS.includes(area) ? CHOICES.slice(0, 2) : CHOICES;
        return (
          <View key={area} style={[styles.row, { borderColor: p.border }]} testID={`access-${area}`}>
            <View style={styles.label}>
              <Text style={[styles.name, { color: p.text }]}>
                {label.en} <Text style={{ color: p.muted }}>· {label.hi}</Text>
              </Text>
              <Text style={[styles.note, { color: p.muted }]}>{label.note}</Text>
            </View>
            <View style={styles.choices}>
              {choices.map((c) => {
                const on = c.level === current;
                return (
                  <Tap
                    key={c.en}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={`${label.en}: ${c.en}`}
                    onPress={() => props.onChange(withLevel(props.value, area, c.level))}
                    style={[
                      styles.chip,
                      { borderColor: on ? p.primary : p.border, backgroundColor: on ? p.primaryTint : p.surface },
                    ]}
                  >
                    <Text style={[styles.chipText, { color: on ? p.primaryDark : p.text }]}>{c.en}</Text>
                  </Tap>
                );
              })}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { gap: 8 },
  row: { borderBottomWidth: 1, paddingBottom: 8, gap: 6 },
  label: { gap: 2 },
  name: { fontSize: 16, fontWeight: '700' },
  note: { fontSize: 13 },
  choices: { flexDirection: 'row', gap: 8 },
  chip: {
    minHeight: TOUCH,
    minWidth: 72,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    borderWidth: 2,
  },
  chipText: { fontSize: 15, fontWeight: '600' },
});
