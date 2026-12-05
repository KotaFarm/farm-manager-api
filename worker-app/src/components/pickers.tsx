import { biParts } from '../lib/lang';
import { StyleSheet, View } from 'react-native';
import { Icon, Text } from 'react-native-paper';
import type { ActivityType, Zone } from '../lib/types';
import { TOUCH, colors as base, radius, useMode, usePalette, type Palette } from './theme';
import type { IconName } from './ui';
import { Tap } from './ui';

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

const selectedStyle = (colors: Palette, on: boolean) => ({
  backgroundColor: on ? colors.primaryTint : colors.surface,
  borderColor: on ? colors.primary : colors.border,
});

/** 4-column grid of big activity tiles (English + local name). */
export function ActivityGrid(props: {
  types: ActivityType[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const colors = usePalette();
  // Owner screens are English only.
  const owner = useMode() === 'owner';
  return (
    <View style={styles.grid}>
      {props.types.map((t) => {
        const on = t.id === props.selectedId;
        const fg = on ? colors.primary : colors.text;
        const { main, second } = owner ? { main: t.name, second: undefined } : biParts(t.name, t.localName ?? undefined);
        return (
          <Tap
            key={t.id}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={t.name}
            onPress={() => props.onSelect(t.id)}
            style={[styles.tile, selectedStyle(colors, on)]}
          >
            <Icon source={iconFor(t.icon)} size={26} color={fg} />
            <Text numberOfLines={1} style={[styles.tileEn, { color: fg }]}>
              {main}
            </Text>
            {second ? (
              <Text numberOfLines={1} style={styles.tileHi}>
                {second}
              </Text>
            ) : null}
          </Tap>
        );
      })}
    </View>
  );
}

/** Wrapping row of zone chips. Tap again to clear (zone is optional). */
export function ZoneChips(props: { zones: Zone[]; selectedId: string | null; onSelect: (id: string | null) => void }) {
  const colors = usePalette();
  return (
    <View style={styles.chips}>
      {props.zones.map((z) => {
        const on = z.id === props.selectedId;
        return (
          <Tap
            key={z.id}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => props.onSelect(on ? null : z.id)}
            style={[styles.chip, selectedStyle(colors, on)]}
          >
            <Text style={[styles.chipText, { color: on ? colors.primary : colors.text }]}>{z.name}</Text>
          </Tap>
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
  const colors = usePalette();
  return (
    <View style={styles.stepperCard}>
      <Text style={styles.stepperLabel}>{props.label}</Text>
      <View style={styles.stepperRow}>
        <Tap
          accessibilityRole="button"
          accessibilityLabel={`Fewer ${props.unitLabel}`}
          onPress={props.onMinus}
          style={[styles.round, styles.roundMinus]}
        >
          <Icon source="minus" size={20} color={colors.text} />
        </Tap>
        <Text style={styles.stepperValue}>{props.value}</Text>
        <Tap
          accessibilityRole="button"
          accessibilityLabel={`More ${props.unitLabel}`}
          onPress={props.onPlus}
          style={[styles.round, { backgroundColor: colors.primary }]}
        >
          <Icon source="plus" size={20} color={colors.onPrimary} />
        </Tap>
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
  tileHi: { fontSize: 11, color: base.muted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: TOUCH, paddingHorizontal: 16, borderRadius: 22, borderWidth: 2, justifyContent: 'center' },
  chipText: { fontSize: 14, fontWeight: '600' },
  stepperCard: {
    flex: 1,
    backgroundColor: base.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: base.border,
    padding: 12,
    gap: 8,
  },
  stepperLabel: { fontSize: 13, color: base.muted, fontWeight: '500' },
  stepperRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepperValue: { fontSize: 26, fontWeight: '700', color: base.text },
  round: { width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, alignItems: 'center', justifyContent: 'center' },
  roundMinus: { borderWidth: 2, borderColor: base.border, backgroundColor: base.surface },
});
