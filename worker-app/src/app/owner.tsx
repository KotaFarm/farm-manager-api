import { Redirect, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon, IconButton, Surface, Text } from 'react-native-paper';
import { AddMenu, SyncDot, OwnerScroll } from '../components/ownerNav';
import { ownerColors as c, radius } from '../components/theme';
import { Header, Screen, Tap, TextLink, type IconName } from '../components/ui';
import { formatKg } from '../lib/harvest';
import { firstName, useOwner } from '../lib/owner';
import { modeBadge } from '../lib/records/access';
import { todayISO } from '../lib/draft';
import { formatDate, formatInr } from '../lib/records/format';
import { checkDue, salesByDay, salesInPeriod, salesTotals } from '../lib/records/summary';
import { useRecords } from '../lib/records/useRecords';
import { formatHours } from '../lib/useLabourReport';
import { useToday } from '../lib/useToday';
import { useAttentionDismissal } from '../lib/attention';
import { ownerTabs } from '../lib/ownerNav';
import { useOwnerWaiting } from '../lib/ownerOutbox';
import { usePhotoFeed } from '../lib/usePhotoFeed';
import { PhotoStrip } from '../components/Photos';
import type { TodayWork } from '../lib/todayWork';

/**
 * Owner / Manager home (the Today tab). What changes every day comes first:
 * who worked today, today's sales, the latest photos and what needs
 * attention (trees due go straight to checking them; its X hides it until
 * something new needs attention, `useAttentionDismissal`), then this month's
 * numbers, the 7-day sales bars and the latest sales. One "+ Add" button
 * offers the daily actions (ownerNav `addActions`). Sales, plantings and
 * trees come from the copy on the phone, so it opens instantly offline;
 * harvest and hours are a saved copy refreshed in the background.
 * Only Owners, Managers and Viewers have Today (they all see sales and the
 * field); an Admin is sent to their Workers tab.
 */
export default function OwnerHomeScreen() {
  const router = useRouter();
  const owner = useOwner();
  const r = useRecords();
  const today = useToday();
  const ownerWaiting = useOwnerWaiting(owner.token, owner.farm?.id);
  const photos = usePhotoFeed();
  const { sales, plantings, trees } = r.data;
  const month = useMemo(() => salesTotals(salesInPeriod(sales, 'month')), [sales]);
  const todaySales = useMemo(() => salesTotals(sales.filter((s) => s.saleDate.slice(0, 10) === todayISO())), [sales]);
  const week = useMemo(() => salesByDay(sales, todayISO()), [sales]);
  const unwell = trees.filter((t) => t.health === 'UNHEALTHY').length;
  const due = trees.filter((t) => checkDue(t)).length;
  const refused = r.ops.filter((o) => o.stuck).length;

  const attention: { key: string; count: number; text: string; path?: string; onPress?: () => void }[] = [];
  if (refused) attention.push({ key: 'refused', count: refused, text: `${refused} change${refused === 1 ? ' was' : 's were'} not accepted` });
  if (ownerWaiting.waiting) attention.push({ key: 'entries', count: ownerWaiting.waiting, text: `${ownerWaiting.waiting} work or harvest entr${ownerWaiting.waiting === 1 ? 'y' : 'ies'} waiting for signal` });
  if (ownerWaiting.refused) {
    const n = ownerWaiting.refused;
    attention.push({
      key: 'entries-refused',
      count: n,
      text: `${n} work or harvest entr${n === 1 ? 'y was' : 'ies were'} not accepted (${ownerWaiting.reason}). Tap to remove and add again.`,
      onPress: () => void ownerWaiting.dropRefused(),
    });
  }
  if (r.waiting) attention.push({ key: 'waiting', count: r.waiting, text: `${r.waiting} change${r.waiting === 1 ? '' : 's'} waiting for signal` });
  if (unwell) attention.push({ key: 'unwell', count: unwell, text: `${unwell} tree${unwell === 1 ? '' : 's'} marked unwell`, path: '/trees' });
  if (due) attention.push({ key: 'due', count: due, text: `${due} tree${due === 1 ? '' : 's'} due for a check`, path: '/trees?due=1' });

  const closed = useAttentionDismissal(owner.farm?.id, attention);

  // Wait for the saved sign-in before deciding (a reload lands here directly).

  if (!owner.ready) return null;

  if (!owner.farm) return <Redirect href="/" />;
  const farm = owner.farm;
  // An Admin (office) has no Today: open their first tab (Workers).
  const tabs = ownerTabs(farm);
  if (tabs[0].key !== 'today') return <Redirect href={tabs[0].path as never} />;

  // Only Owners, Managers and Viewers have Today, and they all see sales and the field.
  const growing = plantings.filter((p) => p.status !== 'FINISHED').length;
  const stats: { key: string; label: string; value: string; note?: string; icon: IconName; path: string }[] = [
    { key: 'sales', label: 'Sales', value: formatInr(month.amountInr), note: `${month.count} sale${month.count === 1 ? '' : 's'}`, icon: 'cash-multiple', path: '/sales' },
    { key: 'harvest', label: 'Harvest', value: today ? formatKg(today.harvestKg) : '—', icon: 'basket', path: '/harvests' },
    { key: 'hours', label: 'Hours worked', value: today ? formatHours(today.hours) : '—', note: 'this month', icon: 'clock-outline', path: '/reports' },
    { key: 'growing', label: 'Growing', value: String(growing), note: `planting${growing === 1 ? '' : 's'}`, icon: 'sprout', path: '/plantings' },
  ];

  const latest = sales.slice(0, 3);

  return (
    <Screen mode="owner" tab="today" fab={<AddMenu />}>
      <Header
        badge={modeBadge(farm.role)}
        title={owner.name ? `Hello, ${firstName(owner.name)}` : 'Today'}
        right={<SyncDot syncing={r.syncing} waiting={r.waiting} refused={refused} online={r.online} syncedAt={r.syncedAt} onPress={() => void r.refresh()} />}
      />
      <OwnerScroll testID="owner-scroll" contentContainerStyle={styles.body}>
        <Text testID="today-line" style={styles.line}>
          {formatDate(todayISO())} · {farm.name}
        </Text>

        {today?.day ? <TodayOnFarm day={today.day} onPress={() => router.push('/reports' as never)} /> : null}

        <Surface elevation={1} style={styles.trendCard}>
          <Tap accessibilityRole="button" accessibilityLabel={`Sales today: ${formatInr(todaySales.amountInr)}`} testID="stat-sales-today" onPress={() => router.push('/sales' as never)} style={styles.trend}>
            <View style={styles.statHead}>
              <Icon source="cash-multiple" size={18} color={c.muted} />
              <Text style={styles.statLabel}>Sales today</Text>
              <Text style={styles.trendTotal}>{formatInr(todaySales.amountInr)}</Text>
            </View>
            <Text style={styles.statNote}>{todaySales.count ? `${todaySales.count} sale${todaySales.count === 1 ? '' : 's'}` : 'No sales yet today'}</Text>
          </Tap>
        </Surface>

        {photos.items?.length ? (
          <View style={styles.section} testID="latest-photos">
            <View style={styles.photosHead}>
              <Text style={styles.sectionTitle}>Latest photos</Text>
              <TextLink label="See all" onPress={() => router.push('/photos' as never)} />
            </View>
            <PhotoStrip uris={photos.items.slice(0, 8).map((p) => p.url)} size={64} label="Farm photo" />
          </View>
        ) : null}

        {closed.hidden ? null : attention.length ? (
          <View style={styles.section} testID="needs-attention">
            <View style={styles.photosHead}>
              <Text style={styles.sectionTitle}>Needs attention</Text>
              <IconButton
                icon="close"
                size={18}
                iconColor={c.muted}
                accessibilityLabel="Hide Needs attention"
                testID="attention-close"
                onPress={closed.dismiss}
                style={styles.close}
              />
            </View>
            {attention.map((a) => (
              <Tap
                key={a.key}
                accessibilityRole="button"
                accessibilityLabel={a.text}
                testID={`attention-${a.key}`}
                disabled={!a.path && !a.onPress}
                onPress={() => (a.onPress ? a.onPress() : router.push(a.path as never))}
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

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>This month</Text>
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
        </View>

        <WeekTrend days={week} onPress={() => router.push('/sales' as never)} />

        {latest.length ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Latest sales</Text>
            {latest.map((s) => (
              <Surface key={s.id} elevation={0} style={styles.rowCard}>
                <Tap
                  accessibilityRole="button"
                  accessibilityLabel={`Open sale ${s.crop?.name ?? 'Other goods'} ${formatInr(s.amountInr)}`}
                  testID={`latest-sale-${s.id}`}
                  onPress={() => router.push(`/sales?sale=${encodeURIComponent(s.id)}` as never)}
                  style={styles.row}
                >
                  <View style={styles.rowMain}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {s.crop?.name ?? 'Other goods'} · {s.customer?.name ?? 'Walk-in'}
                    </Text>
                    <Text style={styles.rowSub}>{formatDate(s.saleDate)}</Text>
                  </View>
                  <Text style={styles.rowValue}>{formatInr(s.amountInr)}</Text>
                  <Icon source="chevron-right" size={20} color={c.muted} />
                </Tap>
              </Surface>
            ))}
          </View>
        ) : null}
      </OwnerScroll>
    </Screen>
  );
}

/** Who worked today: totals, each person's hours and kg, and active workers with no entry yet. */
function TodayOnFarm({ day, onPress }: { day: TodayWork; onPress: () => void }) {
  const shown = day.people.slice(0, 5);
  const more = day.people.length - shown.length;
  const amount = (hours: number, kg: number) => [hours ? formatHours(hours) : null, kg ? formatKg(kg) : null].filter(Boolean).join(' · ');
  return (
    <Surface elevation={1} style={styles.trendCard}>
      <Tap accessibilityRole="button" accessibilityLabel={`Today on the farm: ${day.people.length} people, ${amount(day.hours, day.kg) || 'nothing yet'}`} testID="today-work" onPress={onPress} style={styles.trend}>
        <View style={styles.statHead}>
          <Icon source="account-group" size={18} color={c.muted} />
          <Text style={styles.statLabel}>Today on the farm</Text>
          <Text style={styles.trendTotal}>{amount(day.hours, day.kg)}</Text>
        </View>
        {shown.length ? (
          shown.map((p) => (
            <View key={p.key} style={styles.personRow}>
              <Text style={styles.personName} numberOfLines={1}>
                {p.name}
              </Text>
              <Text style={styles.personAmount}>{amount(p.hours, p.kg)}</Text>
            </View>
          ))
        ) : (
          <Text style={styles.statNote}>No work recorded yet today. Entries show here as soon as workers save them.</Text>
        )}
        {more > 0 ? <Text style={styles.statNote}>+{more} more</Text> : null}
        {day.missing.length ? (
          <Text testID="today-missing" style={styles.missing}>
            No entry yet: {day.missing.join(', ')}
          </Text>
        ) : null}
      </Tap>
    </Surface>
  );
}

/** Sales on each of the last 7 days as small bars (today last), with the week's total. */
function WeekTrend({ days, onPress }: { days: { day: string; amountInr: number }[]; onPress: () => void }) {
  const max = Math.max(1, ...days.map((d) => d.amountInr));
  const total = days.reduce((n, d) => n + d.amountInr, 0);
  return (
    <Surface elevation={1} style={styles.trendCard}>
      <Tap accessibilityRole="button" accessibilityLabel={`Sales, last 7 days: ${formatInr(total)}`} testID="week-trend" onPress={onPress} style={styles.trend}>
        <View style={styles.statHead}>
          <Icon source="cash-multiple" size={18} color={c.muted} />
          <Text style={styles.statLabel}>Sales, last 7 days</Text>
          <Text style={styles.trendTotal}>{formatInr(total)}</Text>
        </View>
        <View style={styles.bars}>
          {days.map((d) => (
            <View key={d.day} style={styles.barCol} accessible accessibilityLabel={`${formatDate(d.day)}: ${formatInr(d.amountInr)}`}>
              <View style={styles.barTrack}>
                {d.amountInr > 0 ? (
                  <View style={[styles.barFill, { height: `${Math.max(4, Math.round((d.amountInr / max) * 100))}%` }]} />
                ) : (
                  <View style={styles.barNone} />
                )}
              </View>
              <Text style={styles.barDay}>{formatDate(d.day).split(' ')[0]}</Text>
            </View>
          ))}
        </View>
      </Tap>
    </Surface>
  );
}

const styles = StyleSheet.create({
  photosHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  close: { width: 44, height: 44, marginVertical: -12, marginRight: -10 },
  trendCard: { borderRadius: radius.lg, backgroundColor: c.surface },
  trend: { padding: 14, gap: 10, borderRadius: radius.lg },
  trendTotal: { fontSize: 15, fontWeight: '800', color: c.primary },
  bars: { flexDirection: 'row', gap: 8, height: 72, alignItems: 'flex-end' },
  barCol: { flex: 1, alignItems: 'center', gap: 4, height: '100%' },
  // No grey box behind the bars: a day without sales is a flat line, not an empty slot.
  barTrack: { flex: 1, width: '100%', justifyContent: 'flex-end' },
  barFill: { width: '100%', borderRadius: 4, backgroundColor: c.primary },
  barNone: { width: '100%', height: 2, borderRadius: 1, backgroundColor: c.border },
  barDay: { fontSize: 11, color: c.muted },
  personRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  personName: { flex: 1, fontSize: 15, fontWeight: '600', color: c.text },
  personAmount: { fontSize: 15, fontWeight: '700', color: c.primary },
  missing: { fontSize: 13, color: c.warnText, fontWeight: '600' },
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
  rowCard: { borderRadius: radius.md, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, minHeight: 48 },
  rowMain: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 15, fontWeight: '700', color: c.text },
  rowSub: { fontSize: 12, color: c.muted },
  rowValue: { fontSize: 16, fontWeight: '800', color: c.primary },
});
