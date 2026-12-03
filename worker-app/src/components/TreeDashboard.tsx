import { ScrollView, StyleSheet, View } from 'react-native';
import { Icon, Surface, Text, TouchableRipple } from 'react-native-paper';
import { formatDate } from '../lib/records/format';
import { HEALTH, HEALTH_TONE, label } from '../lib/records/labels';
import type { GrowthPhoto, TreeGroup, TreeStats } from '../lib/records/summary';
import type { TreeView } from '../lib/types';
import { PhotoImage } from './Photos';
import { Badge } from './records';
import { ownerColors as c, radius, TOUCH } from './theme';

/** What the dashboard tiles filter the list by. */
export type TreeFilter = 'ALL' | 'DUE' | 'UNHEALTHY' | 'DEAD';

/** Trees at a glance (shown only when there are trees, so the health bar always has a part): numbers that matter (tap one to list those trees), health mix and the newest growth photos. */
export function TreeDashboard(props: {
  stats: TreeStats;
  photos: GrowthPhoto[];
  filter: TreeFilter;
  onFilter: (f: TreeFilter) => void;
  onOpenTree: (id: string) => void;
}) {
  const { stats } = props;
  const tiles: { value: TreeFilter; en: string; count: number; tone: string }[] = [
    { value: 'DUE', en: 'Check due', count: stats.due, tone: c.primary },
    { value: 'UNHEALTHY', en: 'Unhealthy', count: stats.unhealthy, tone: HEALTH_TONE.UNHEALTHY.fg },
    { value: 'DEAD', en: 'Dead', count: stats.dead, tone: HEALTH_TONE.DEAD.fg },
  ];
  const parts = [
    { key: 'HEALTHY', n: stats.healthy, color: '#3E9A5C', en: 'healthy' },
    { key: 'UNHEALTHY', n: stats.unhealthy, color: '#E0A43A', en: 'unhealthy' },
    { key: 'DEAD', n: stats.dead, color: '#C2410C', en: 'dead' },
    { key: 'NONE', n: stats.unknown, color: c.border, en: 'not set' },
  ].filter((p) => p.n > 0);
  return (
    <Surface elevation={1} style={styles.card} testID="tree-dashboard">
      <View style={styles.tiles}>
        {tiles.map((t) => {
          const on = props.filter === t.value;
          return (
            <TouchableRipple
              key={t.value}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${t.en}: ${t.count}`}
              onPress={() => props.onFilter(on ? 'ALL' : t.value)}
              borderless
              style={[styles.tile, on && styles.tileOn]}
            >
              <View>
                <Text style={[styles.tileValue, { color: t.count ? t.tone : c.muted }]}>{t.count}</Text>
                <Text style={styles.tileLabel}>{t.en}</Text>
              </View>
            </TouchableRipple>
          );
        })}
      </View>
      <View style={styles.health}>
          <View style={styles.bar} accessible accessibilityLabel={`Health: ${parts.map((p) => `${p.n} ${p.en}`).join(', ')}`}>
            {parts.map((p) => (
              <View key={p.key} style={{ flex: p.n, backgroundColor: p.color }} />
            ))}
          </View>
          <View style={styles.legend}>
            {parts.map((p) => (
              <View key={p.key} style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: p.color }]} />
                <Text style={styles.legendText}>
                  {p.n} {p.en}
                </Text>
              </View>
            ))}
          </View>
      </View>
      {props.photos.length ? (
        <View style={styles.photos}>
          <Text style={styles.heading}>Latest growth photos</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.photoRow} testID="growth-photos">
            {props.photos.map((p) => (
              <TouchableRipple
                key={`${p.treeId}:${p.url}`}
                accessibilityRole="button"
                accessibilityLabel={`Photo of ${p.tag}, ${formatDate(p.day)}`}
                onPress={() => props.onOpenTree(p.treeId)}
                borderless
                style={styles.photo}
              >
                <View>
                  <PhotoImage uri={p.url} label={`Tree ${p.tag}`} style={styles.photoImg} />
                  <Text style={styles.photoTag} numberOfLines={1}>
                    {p.tag}
                  </Text>
                  <Text style={styles.photoDay}>{formatDate(p.day)}</Text>
                </View>
              </TouchableRipple>
            ))}
          </ScrollView>
        </View>
      ) : null}
    </Surface>
  );
}

/** One crop or field: a header with its numbers; open it to see its trees. */
export function TreeGroupCard(props: {
  group: TreeGroup;
  open: boolean;
  onToggle: () => void;
  /** The line under each tree's tag (field or crop, last check). */
  line: (t: TreeView) => string;
  pending: Set<string>;
  errors: Map<string, string>;
  onOpenTree: (id: string) => void;
}) {
  const { group: g } = props;
  const meta = [`${g.trees.length} ${g.trees.length === 1 ? 'tree' : 'trees'}`, g.due ? `${g.due} due` : null, g.unhealthy ? `${g.unhealthy} unhealthy` : null].filter(Boolean).join(' · ');
  return (
    <Surface elevation={1} style={styles.group} testID={`tree-group-${g.key}`}>
      <TouchableRipple
        accessibilityRole="button"
        accessibilityLabel={`${g.label}, ${meta}`}
        accessibilityState={{ expanded: props.open }}
        onPress={props.onToggle}
        rippleColor={c.primaryTint}
        style={styles.groupHead}
      >
        <View style={styles.groupHeadRow}>
          <View style={styles.flex}>
            <Text variant="titleMedium" style={styles.groupTitle} numberOfLines={1}>
              {g.label}
              {g.hi ? <Text style={styles.groupHi}>{`  ${g.hi}`}</Text> : null}
            </Text>
            <Text style={styles.groupMeta}>{meta}</Text>
          </View>
          <Icon source={props.open ? 'chevron-up' : 'chevron-down'} size={24} color={c.muted} />
        </View>
      </TouchableRipple>
      {props.open
        ? g.trees.map((t) => (
            <TouchableRipple key={t.id} accessibilityRole="button" accessibilityLabel={`Tree ${t.tag}`} onPress={() => props.onOpenTree(t.id)} rippleColor={c.primaryTint} style={styles.row}>
              <View style={styles.rowInner}>
                <View style={styles.flex}>
                  <Text style={styles.rowTag}>{t.tag}</Text>
                  <Text style={styles.rowLine} numberOfLines={1}>
                    {props.line(t)}
                  </Text>
                  {props.errors.get(t.id) ? <Text style={styles.rowError}>Not accepted: {props.errors.get(t.id)}</Text> : null}
                </View>
                {props.pending.has(t.id) ? (
                  <View accessible accessibilityLabel="Waiting to send">
                    <Icon source="cloud-upload-outline" size={18} color={c.warnText} />
                  </View>
                ) : null}
                {t.health ? <Badge text={label(HEALTH, t.health) as string} {...HEALTH_TONE[t.health]} /> : null}
              </View>
            </TouchableRipple>
          ))
        : null}
    </Surface>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: c.surface, borderRadius: radius.lg, padding: 12, gap: 12 },
  tiles: { flexDirection: 'row', gap: 8 },
  tile: { flex: 1, minHeight: TOUCH, borderRadius: radius.md, backgroundColor: c.ground, paddingVertical: 10, paddingHorizontal: 10, borderWidth: 1.5, borderColor: 'transparent' },
  tileOn: { borderColor: c.primary, backgroundColor: c.primaryTint },
  tileValue: { fontSize: 24, fontWeight: '800' },
  tileLabel: { fontSize: 13, fontWeight: '600', color: c.muted },
  health: { gap: 6 },
  bar: { flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', backgroundColor: c.ground },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 4 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { fontSize: 13, color: c.muted },
  photos: { gap: 8 },
  heading: { fontSize: 13, fontWeight: '700', color: c.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  photoRow: { gap: 8 },
  photo: { borderRadius: radius.sm },
  photoImg: { width: 88, height: 88, borderRadius: radius.sm, backgroundColor: '#E5E7E1' },
  photoTag: { fontSize: 13, fontWeight: '700', color: c.text, marginTop: 4, width: 88 },
  photoDay: { fontSize: 12, color: c.muted },
  group: { backgroundColor: c.surface, borderRadius: radius.lg, overflow: 'hidden' },
  groupHead: { minHeight: 60, paddingHorizontal: 14, paddingVertical: 10, justifyContent: 'center' },
  groupHeadRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  groupTitle: { fontWeight: '800', color: c.text },
  groupHi: { fontSize: 14, fontWeight: '500', color: c.muted },
  groupMeta: { fontSize: 13.5, color: c.muted, marginTop: 2 },
  row: { minHeight: 56, paddingHorizontal: 14, paddingVertical: 8, borderTopWidth: 1, borderTopColor: c.border, justifyContent: 'center' },
  rowInner: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowTag: { fontSize: 16, fontWeight: '700', color: c.text },
  rowLine: { fontSize: 13.5, color: c.muted },
  rowError: { fontSize: 13, color: c.errorText },
  flex: { flex: 1 },
});
