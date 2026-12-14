import { Redirect, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon, IconButton, Surface, Text } from 'react-native-paper';
import { AddMenu, SyncDot, OwnerScroll } from '../components/ownerNav';
import { ownerColors as c, radius } from '../components/theme';
import { Header, Screen, Tap, TextLink } from '../components/ui';
import { formatKg } from '../lib/harvest';
import { firstName, useOwner } from '../lib/owner';
import { modeBadge } from '../lib/records/access';
import { todayISO } from '../lib/draft';
import { formatDate, formatInr } from '../lib/records/format';
import { buyerLabel, checkDue, salesInPeriod, salesTotals, type SalesTotals } from '../lib/records/summary';
import { useRecords } from '../lib/records/useRecords';
import { formatHours } from '../lib/useLabourReport';
import { useToday } from '../lib/useToday';
import { useAttentionDismissal } from '../lib/attention';
import { ownerTabs } from '../lib/ownerNav';
import { useOwnerWaiting } from '../lib/ownerOutbox';
import { PhotoStrip } from '../components/Photos';
import type { TodayWork } from '../lib/types';
import { PlantingChecksCard } from '../components/PlantingChecksCard';
import { TasksCard } from '../components/TasksCard';
import { OwnerUploads } from '../components/UploadStatus';
import { FarmReviewRow } from '../components/FarmReviewRow';
import { FeatureTip } from '../components/FeatureTip';

/**
 * Owner / Manager home (the Today tab), one phone screen (Gagan, Dec 2026:
 * "make it minimalist"). It opens on one row of tiles with today's numbers
 * (Gagan: "you say today but show data for the week"): sales today, harvest
 * today and plantings growing, each with this month under it and opening
 * its screen. Then who worked today, tasks (`TasksCard`: Owners give them,
 * Managers mark them done), what needs attention (only when something does;
 * trees due go straight to checking them; its X hides it until something
 * new needs attention, `useAttentionDismissal`), the latest sales (Gagan:
 * sales matter most here) and a row of the latest
 * photos. One "+ Add" button offers the daily actions
 * (ownerNav `addActions`). Sales, plantings and trees come from the copy on
 * the phone, so it opens instantly offline; numbers, tasks and photos come
 * from one request (`useToday`, `GET /today`), its saved copy first.
 * A new monthly farm review shows as one row (`FarmReviewRow`) until it is
 * opened on this phone.
 * Only Owners, Managers and Viewers have Today (they all see sales and the
 * field); an Admin is sent to their Workers tab.
 */
export default function OwnerHomeScreen() {
  const router = useRouter();
  const owner = useOwner();
  const r = useRecords();
  const today = useToday();
  const ownerWaiting = useOwnerWaiting(owner.token, owner.farm?.id);
  const { sales, plantings, trees } = r.data;
  const month = useMemo(() => salesTotals(salesInPeriod(sales, 'month')), [sales]);
  const todaySales = useMemo(() => salesTotals(sales.filter((s) => s.saleDate.slice(0, 10) === todayISO())), [sales]);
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
  // Today first (Gagan: "you say today but show the week"), this month under it.
  const tiles: { key: string; label: string; value: string; note: string; path: string }[] = [
    { key: 'sales', label: 'Sales today', value: formatInr(todaySales.amountInr), note: `${formatInr(month.amountInr)} this month`, path: '/sales' },
    {
      key: 'harvest',
      label: 'Harvest today',
      value: today?.day ? formatKg(today.day.kg) : '—',
      note: today ? `${formatKg(today.harvestKg)} this month` : '— this month',
      path: '/harvests',
    },
    { key: 'growing', label: 'Growing', value: String(growing), note: `planting${growing === 1 ? '' : 's'}`, path: '/plantings' },
  ];
  const photos = today?.photos ?? [];
  const latest = sales.slice(0, LATEST_SALES);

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

        <OwnerUploads farmId={farm.id} token={owner.token} />

        <View style={styles.numbers} testID="today-tiles">
          {tiles.map((t) => (
            <Tap
              key={t.key}
              accessibilityRole="button"
              accessibilityLabel={`${t.label}: ${t.value}, ${t.note}`}
              testID={`stat-${t.key}`}
              onPress={() => router.push(t.path as never)}
              style={styles.number}
            >
              <Text style={styles.numberLabel}>{t.label}</Text>
              <Text style={styles.numberValue} numberOfLines={1} adjustsFontSizeToFit>
                {t.value}
              </Text>
              <Text style={styles.note}>{t.note}</Text>
            </Tap>
          ))}
        </View>

        {today?.day ? <TodayOnFarm day={today.day} sales={todaySales} onPress={() => router.push('/work' as never)} /> : null}

        {/* A new monthly farm review, until it is opened (Owners and Managers). */}
        <FarmReviewRow />

        {/* Tasks come with Today's one request; until it is known, the card shows its own saved copy. */}
        <TasksCard seed={today ? (today.tasks ?? null) : null} />

        {/* Planting checks come with Today's one request; the API decides what to ask. */}
        {today?.plantings ? <PlantingChecksCard checks={today.plantings} /> : null}

        {closed.hidden || !attention.length ? null : (
          <View style={styles.section} testID="needs-attention">
            {attention.map((a, i) => (
              <View key={a.key} style={styles.warnRow}>
                <Tap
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
                {i === 0 ? (
                  <IconButton
                    icon="close"
                    size={18}
                    iconColor={c.muted}
                    accessibilityLabel="Hide Needs attention"
                    testID="attention-close"
                    onPress={closed.dismiss}
                    style={styles.close}
                  />
                ) : (
                  <View style={styles.close} />
                )}
              </View>
            ))}
          </View>
        )}

        {latest.length ? (
          <View style={styles.section} testID="latest-sales">
            <Text style={styles.sectionTitle}>Latest sales</Text>
            {latest.map((s) => (
              <Tap
                key={s.id}
                accessibilityRole="button"
                accessibilityLabel={`Open sale ${s.crop?.name ?? 'Other goods'} ${formatInr(s.amountInr)}`}
                testID={`latest-sale-${s.id}`}
                onPress={() => router.push(`/sales?sale=${encodeURIComponent(s.id)}` as never)}
                style={styles.row}
              >
                <View style={styles.rowMain}>
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {s.crop?.name ?? 'Other goods'} · {buyerLabel(s)}
                  </Text>
                  <Text style={styles.note}>{formatDate(s.saleDate)}</Text>
                </View>
                <Text style={styles.total}>{formatInr(s.amountInr)}</Text>
                <Icon source="chevron-right" size={20} color={c.muted} />
              </Tap>
            ))}
          </View>
        ) : null}

        {photos.length ? (
          <View style={styles.section} testID="latest-photos">
            <View style={styles.head}>
              <Text style={styles.sectionTitle}>Latest photos</Text>
              <TextLink label="See all" onPress={() => router.push('/photos' as never)} />
            </View>
            <PhotoStrip uris={photos.slice(0, PHOTOS_SHOWN).map((p) => p.url)} size={60} label="Farm photo" />
          </View>
        ) : null}
      </OwnerScroll>
    </Screen>
  );
}

/** Sales listed under the tiles (Gagan: sales matter most on Today). */
export const LATEST_SALES = 3;

/** Photos in Today's one row (the API sends a few spare for ones that fail to load). */
export const PHOTOS_SHOWN = 5;

/** Crops named on Today's "Sold" line before "+N more". */
export const SOLD_CROPS_SHOWN = 3;

/**
 * Who worked today: totals, each person's hours and kg, and what was sold
 * today (Gagan, Dec 2026: "Today on farm does not show sell?"). Sales come
 * from the records copy (like the Sales today tile), so a sale saved on this
 * phone shows at once, even offline.
 */
function TodayOnFarm({ day, sales, onPress }: { day: TodayWork; sales: SalesTotals; onPress: () => void }) {
  const shown = day.people.slice(0, 5);
  const more = day.people.length - shown.length;
  const amount = (hours: number, kg: number) => [hours ? formatHours(hours) : null, kg ? formatKg(kg) : null].filter(Boolean).join(' · ');
  const total = [amount(day.hours, day.kg), sales.count ? formatInr(sales.amountInr) : null].filter(Boolean).join(' · ');
  const crops = sales.byCrop.slice(0, SOLD_CROPS_SHOWN).map((g) => g.label);
  const moreCrops = sales.byCrop.length - crops.length;
  const sold = sales.count ? `Sold ${crops.join(', ')}${moreCrops > 0 ? ` +${moreCrops} more` : ''}` : '';
  return (
    <Surface elevation={1} style={styles.card}>
      <Tap
        accessibilityRole="button"
        accessibilityLabel={`Today on the farm: ${day.people.length} people, ${total || 'nothing yet'}`}
        testID="today-work"
        onPress={onPress}
        style={styles.cardTap}
      >
        <View style={styles.statHead}>
          <Icon source="account-group" size={18} color={c.muted} />
          <Text style={styles.statLabel}>Today on the farm</Text>
          <Text style={styles.total}>{total}</Text>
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
        ) : sales.count ? null : (
          <Text style={styles.note}>No work recorded yet today. Entries show here as soon as workers save them; tap to see earlier days.</Text>
        )}
        {more > 0 ? <Text style={styles.note}>+{more} more</Text> : null}
        {sales.count ? (
          <View style={styles.personRow} testID="today-sold">
            <Icon source="cash-multiple" size={18} color={c.muted} />
            <Text style={styles.personName} numberOfLines={1}>
              {sold}
            </Text>
            <Text style={styles.personAmount}>{formatInr(sales.amountInr)}</Text>
          </View>
        ) : null}
      </Tap>
      <FeatureTip id="2026-12-work-log" />
    </Surface>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 14, paddingBottom: 110 },
  line: { fontSize: 14, color: c.muted },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  section: { gap: 8 },
  sectionTitle: { fontSize: 13, fontWeight: '700', color: c.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  card: { borderRadius: radius.lg, backgroundColor: c.surface },
  cardTap: { padding: 14, gap: 10, borderRadius: radius.lg },
  statHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  statLabel: { flex: 1, fontSize: 13, color: c.muted, fontWeight: '600' },
  total: { fontSize: 15, fontWeight: '800', color: c.primary },
  note: { fontSize: 12, color: c.muted },
  personRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  personName: { flex: 1, fontSize: 15, fontWeight: '600', color: c.text },
  personAmount: { fontSize: 15, fontWeight: '700', color: c.primary },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, minHeight: 48, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface },
  rowMain: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 15, fontWeight: '700', color: c.text },
  numbers: { flexDirection: 'row', gap: 10 },
  number: { flex: 1, minWidth: 0, padding: 12, gap: 2, minHeight: 64, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface },
  numberLabel: { fontSize: 12, fontWeight: '600', color: c.muted },
  numberValue: { fontSize: 20, fontWeight: '800', color: c.primary },
  warnRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  warn: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 14, borderRadius: radius.md, backgroundColor: c.warnBg },
  warnText: { flex: 1, fontSize: 15, fontWeight: '600', color: c.warnText },
  close: { width: 44, height: 44, margin: 0 },
});
