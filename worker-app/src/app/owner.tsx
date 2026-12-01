import { Redirect, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Icon, Surface, Text } from 'react-native-paper';
import { AddMenu, SyncDot } from '../components/ownerNav';
import { ownerColors as c, radius } from '../components/theme';
import { Header, Screen, Tap, type IconName } from '../components/ui';
import { formatKg } from '../lib/harvest';
import { firstName, useOwner } from '../lib/owner';
import { farmCan } from '../lib/permissions';
import { canSeePlantings, canSeeSales, canSeeTrees, modeBadge } from '../lib/records/access';
import { formatDate, formatInr } from '../lib/records/format';
import { checkDue, salesInPeriod, salesTotals } from '../lib/records/summary';
import { useRecords } from '../lib/records/useRecords';
import { formatHours } from '../lib/useLabourReport';
import { useToday } from '../lib/useToday';

/**
 * Owner / Manager home (the Today tab): this month's numbers, what needs
 * attention, the latest sales and one "+ Add" button. Sales, plantings and
 * trees come from the copy on the phone, so it opens instantly offline;
 * harvest and hours are a saved copy refreshed in the background.
 * Each number only shows to people allowed to see it.
 */
export default function OwnerHomeScreen() {
  const router = useRouter();
  const owner = useOwner();
  const r = useRecords();
  const today = useToday();
  const { sales, plantings, trees } = r.data;
  const month = useMemo(() => salesTotals(salesInPeriod(sales, 'month')), [sales]);
  const unwell = trees.filter((t) => t.health === 'UNHEALTHY').length;
  const due = trees.filter((t) => checkDue(t)).length;

  if (!owner.farm) return <Redirect href="/" />;
  const farm = owner.farm;
  const refused = r.ops.filter((o) => o.stuck).length;

  const stats: { key: string; label: string; value: string; note?: string; icon: IconName; path: string }[] = [];
  if (canSeeSales(farm)) {
    stats.push({
      key: 'sales',
      label: 'Sales this month',
      value: formatInr(month.amountInr),
      note: `${month.count} sale${month.count === 1 ? '' : 's'}`,
      icon: 'cash-multiple',
      path: '/sales',
    });
  }
  if (farmCan(farm, 'reports:read')) {
    stats.push({ key: 'harvest', label: 'Harvest this month', value: today ? formatKg(today.harvestKg) : '—', icon: 'basket', path: '/harvests' });
    stats.push({
      key: 'hours',
      label: 'Hours worked',
      value: today ? formatHours(today.hours) : '—',
      note: 'this month',
      icon: 'clock-outline',
      path: '/reports',
    });
  }
  if (canSeePlantings(farm)) {
    const growing = plantings.filter((p) => p.status !== 'FINISHED').length;
    stats.push({ key: 'growing', label: 'Growing', value: String(growing), note: `planting${growing === 1 ? '' : 's'}`, icon: 'sprout', path: '/plantings' });
  }

  const attention: { key: string; text: string; path?: string }[] = [];
  if (refused) attention.push({ key: 'refused', text: `${refused} change${refused === 1 ? ' was' : 's were'} not accepted` });
  if (r.waiting) attention.push({ key: 'waiting', text: `${r.waiting} change${r.waiting === 1 ? '' : 's'} waiting for signal` });
  if (canSeeTrees(farm) && unwell) attention.push({ key: 'unwell', text: `${unwell} tree${unwell === 1 ? '' : 's'} marked unwell`, path: '/trees' });
  if (canSeeTrees(farm) && due) attention.push({ key: 'due', text: `${due} tree${due === 1 ? '' : 's'} due for a check`, path: '/trees' });

  const latest = canSeeSales(farm) ? sales.slice(0, 3) : [];

  return (
    <Screen mode="owner" tab="today" fab={<AddMenu />}>
      <Header
        badge={modeBadge(farm.role)}
        title={owner.name ? `Hello, ${firstName(owner.name)}` : 'Today'}
        right={<SyncDot syncing={r.syncing} waiting={r.waiting} refused={refused} online={r.online} syncedAt={r.syncedAt} onPress={() => void r.refresh()} />}
      />
      <ScrollView contentContainerStyle={styles.body}>
        <Text testID="today-line" style={styles.line}>
          {formatDate(new Date().toISOString().slice(0, 10))} · {farm.name}
        </Text>

        {stats.length ? (
          <View style={styles.grid}>
            {stats.map((s) => (
              <Surface key={s.key} elevation={1} style={styles.stat}>
                <Tap
                  accessibilityRole="button"
                  accessibilityLabel={`${s.label}: ${s.value}`}
                  testID={`stat-${s.key}`}
                  onPress={() => router.push(s.path as never)}
                  style={styles.statTap}
                >
                  <View style={styles.statHead}>
                    <Icon source={s.icon} size={18} color={c.muted} />
                    <Text style={styles.statLabel} numberOfLines={1}>
                      {s.label}
                    </Text>
                  </View>
                  <Text style={styles.statValue} numberOfLines={1}>
                    {s.value}
                  </Text>
                  {s.note ? <Text style={styles.statNote}>{s.note}</Text> : null}
                </Tap>
              </Surface>
            ))}
          </View>
        ) : null}

        {attention.length ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Needs attention</Text>
            {attention.map((a) => (
              <Tap
                key={a.key}
                accessibilityRole="button"
                accessibilityLabel={a.text}
                testID={`attention-${a.key}`}
                disabled={!a.path}
                onPress={() => router.push(a.path as never)}
                style={styles.warn}
              >
                <Icon source="alert-circle-outline" size={20} color={c.warnText} />
                <Text style={styles.warnText}>{a.text}</Text>
                {a.path ? <Icon source="chevron-right" size={20} color={c.warnText} /> : null}
              </Tap>
            ))}
          </View>
        ) : (
          <View style={styles.ok} testID="all-good">
            <Icon source="check-circle-outline" size={20} color={c.primary} />
            <Text style={styles.okText}>Nothing needs attention</Text>
          </View>
        )}

        {latest.length ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Latest sales</Text>
            {latest.map((s) => (
              <Surface key={s.id} elevation={0} style={styles.row}>
                <View style={styles.rowMain}>
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {s.crop?.name ?? 'Other goods'} · {s.customer?.name ?? 'Walk-in'}
                  </Text>
                  <Text style={styles.rowSub}>{formatDate(s.saleDate)}</Text>
                </View>
                <Text style={styles.rowValue}>{formatInr(s.amountInr)}</Text>
              </Surface>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16, paddingBottom: 110 },
  line: { fontSize: 14, color: c.muted },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  stat: { flexBasis: '47%', flexGrow: 1, borderRadius: radius.lg, backgroundColor: c.surface },
  statTap: { padding: 14, gap: 4, borderRadius: radius.lg, minHeight: 96 },
  statHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  statLabel: { flex: 1, fontSize: 13, color: c.muted, fontWeight: '600' },
  statValue: { fontSize: 26, fontWeight: '800', color: c.primary },
  statNote: { fontSize: 12, color: c.muted },
  section: { gap: 8 },
  sectionTitle: { fontSize: 13, fontWeight: '700', color: c.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  warn: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 14, borderRadius: radius.md, backgroundColor: c.warnBg },
  warnText: { flex: 1, fontSize: 15, fontWeight: '600', color: c.warnText },
  ok: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 14, borderRadius: radius.md, backgroundColor: c.primaryTint },
  okText: { fontSize: 15, fontWeight: '600', color: c.primary },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.border,
  },
  rowMain: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 15, fontWeight: '700', color: c.text },
  rowSub: { fontSize: 12, color: c.muted },
  rowValue: { fontSize: 16, fontWeight: '800', color: c.primary },
});
