import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { ActivityType, Zone } from '../lib/types';
import { TOUCH, colors, radius } from './theme';
import type { IconName } from './ui';

/** Icon for each activity type's `icon` key (set by the API seed). */
const ICONS: Record<string, IconName> = {
  irrigation: 'water',
  weeding: 'sprout',
  harvesting: 'basket',
  planting: 'seed',
  'land-prep': 'shovel',
  'pest-control': 'bug',
  construction: 'hammer',
  pruning: 'content-cut',
  maintenance: 'wrench',
};

export function iconFor(key: string | null): IconName {
  return (key && ICONS[key]) || 'dots-horizontal';
}

const selectedStyle = (on: boolean) => ({
  backgroundColor: on ? colors.primaryTint : colors.surface,
  borderColor: on ? colors.primary : colors.border,
});

/** 4-column grid of big activity tiles (English + local name). */
export function ActivityGrid(props: {
  types: ActivityType[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <View style={styles.grid}>
      {props.types.map((t) => {
        const on = t.id === props.selectedId;
        const fg = on ? colors.primary : colors.text;
        return (
          <Pressable
            key={t.id}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={t.name}
            onPress={() => props.onSelect(t.id)}
            style={[styles.tile, selectedStyle(on)]}
          >
            <MaterialCommunityIcons name={iconFor(t.icon)} size={26} color={fg} />
            <Text numberOfLines={1} style={[styles.tileEn, { color: fg }]}>
              {t.name}
            </Text>
            {t.localName ? (
              <Text numberOfLines={1} style={styles.tileHi}>
                {t.localName}
              </Text>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** Wrapping row of zone chips. Tap again to clear (zone is optional). */
export function ZoneChips(props: { zones: Zone[]; selectedId: string | null; onSelect: (id: string | null) => void }) {
  return (
    <View style={styles.chips}>
      {props.zones.map((z) => {
        const on = z.id === props.selectedId;
        return (
          <Pressable
            key={z.id}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => props.onSelect(on ? null : z.id)}
            style={[styles.chip, selectedStyle(on)]}
          >
            <Text style={[styles.chipText, { color: on ? colors.primary : colors.text }]}>{z.name}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** − value + with big round buttons. */
export function Stepper(props: {
  label: string;
  value: number;
  onMinus: () => void;
  onPlus: () => void;
  unitLabel: string;
}) {
  return (
    <View style={styles.stepperCard}>
      <Text style={styles.stepperLabel}>{props.label}</Text>
      <View style={styles.stepperRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Fewer ${props.unitLabel}`}
          onPress={props.onMinus}
          style={[styles.round, styles.roundMinus]}
        >
          <MaterialCommunityIcons name="minus" size={20} color={colors.text} />
        </Pressable>
        <Text style={styles.stepperValue}>{props.value}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`More ${props.unitLabel}`}
          onPress={props.onPlus}
          style={[styles.round, styles.roundPlus]}
        >
          <MaterialCommunityIcons name="plus" size={20} color={colors.onPrimary} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tile: {
    width: '23.5%',
    height: 86,
    borderRadius: radius.md,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: 2,
  },
  tileEn: { fontSize: 11.5, fontWeight: '600' },
  tileHi: { fontSize: 11, color: colors.muted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: TOUCH, paddingHorizontal: 16, borderRadius: 22, borderWidth: 2, justifyContent: 'center' },
  chipText: { fontSize: 14, fontWeight: '600' },
  stepperCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    gap: 8,
  },
  stepperLabel: { fontSize: 13, color: colors.muted, fontWeight: '500' },
  stepperRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepperValue: { fontSize: 26, fontWeight: '700', color: colors.text },
  round: { width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, alignItems: 'center', justifyContent: 'center' },
  roundMinus: { borderWidth: 2, borderColor: colors.border, backgroundColor: colors.surface },
  roundPlus: { backgroundColor: colors.primary },
});
