import { StyleSheet, View } from 'react-native';
import type { FarmReviewLight } from '../lib/types';

/** Light colours, with the level's word always shown beside them (never colour alone). */
export const LEVEL: Record<FarmReviewLight['level'], { label: string; color: string }> = {
  good: { label: 'Good', color: '#2F9A50' },
  watch: { label: 'Watch', color: '#D9971E' },
  risk: { label: 'Risk', color: '#C8372D' },
};

export const AREA: Record<FarmReviewLight['area'], string> = {
  water: 'Irrigation water',
  soil: 'Soil',
  crops: 'Crop health',
  harvests: 'Harvests',
  sales: 'Sales',
  trees: 'Trees',
  records: 'Records',
};

/** A row of small dots, one per light (Today's row). */
export function LightDots({ lights }: { lights: FarmReviewLight[] }) {
  return (
    <View style={styles.dots}>
      {lights.map((l) => (
        <View key={l.area} style={[styles.dot, { backgroundColor: LEVEL[l.level].color }]} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  dots: { flexDirection: 'row', gap: 5 },
  dot: { width: 11, height: 11, borderRadius: 6 },
});
