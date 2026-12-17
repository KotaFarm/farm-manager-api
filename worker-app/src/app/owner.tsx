import { Redirect, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon, IconButton, Text } from 'react-native-paper';
import { AddMenu, SyncDot, OwnerScroll } from '../components/ownerNav';
import { ownerColors as c, radius } from '../components/theme';
import { Header, Screen, Tap } from '../components/ui';
import { formatKgShort } from '../lib/harvest';
import { firstName, useOwner } from '../lib/owner';
import { modeBadge } from '../lib/records/access';
import { todayISO } from '../lib/draft';
import { formatDate, formatInr } from '../lib/records/format';
import { checkDue, salesInPeriod, salesTotals } from '../lib/records/summary';
import { useRecords } from '../lib/records/useRecords';
import { useToday } from '../lib/useToday';
import { useAttentionDismissal } from '../lib/attention';
import { ownerTabs } from '../lib/ownerNav';
import { useOwnerWaiting } from '../lib/ownerOutbox';
import { PlantingChecksCard } from '../components/PlantingChecksCard';
import { LatestUpdates, TasksPill } from '../components/LatestUpdates';
import { OwnerUploads } from '../components/UploadStatus';
import { FarmReviewRow } from '../components/FarmReviewRow';
import { TopUpdatersCard } from '../components/Trophy';
import { api } from '../lib/api';
import { KEYS } from '../lib/storage';
import { farmCan } from '../lib/permissions';
import { useTopUpdaters } from '../lib/topUpdaters';

/**
 * Owner / Manager home (the Today tab), one phone screen (Gagan, Dec 2026:
 * "make it minimalist"; then "task eating up space on main screen. I want
 * latest updates to show first. Tasks are long running"). It opens on the
 * date with a small tasks pill (`TasksPill`: open count and late ones,
 * opens `/tasks`), one row of tiles with today's numbers (Gagan: "you say
 * today but show data for the week"): sales today, harvest today and
 * plantings growing, each with this month under it and opening its
 * screen. Then what needs attention (only when something does; trees due
 * go straight to checking them; its X hides it until something new needs
 * attention, `useAttentionDismissal`), and **Latest updates**
 * (`LatestUpdates`): sales, harvests, today's work, photo updates and task
 * news in one list, newest first, as the API picks them (`GET /today` →
 * `updates`). Tasks no longer have a card here: they live on their own
 * screen and show in the updates only when given or done. One "+ Add"
 * button offers the daily actions (ownerNav `addActions`). Sales today,
 * plantings and trees come from the copy on the phone, so they show
 * instantly offline; numbers, updates and tasks come from one request
 * (`useToday`, `GET /today`), its saved copy first.
 * A new monthly farm review shows as one row (`FarmReviewRow`) until it is
 * opened on this phone; planting checks (`PlantingChecksCard`) only when
 * the API asks something.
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
  // Last week's trophy: a Manager who won sees it, an Owner sees who won.
  const farmId = owner.farm?.id;
  const stars = useTopUpdaters(async () => api.topUpdaters(await owner.token(), farmId), farmId && farmCan(owner.farm, 'field:read') ? `${KEYS.reads}.topUpdaters.${farmId}` : null);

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
      value: today?.day ? formatKgShort(today.day.kg) : '—',
      note: today ? `${formatKgShort(today.harvestKg)} this month` : '— this month',
      path: '/harvests',
    },
    { key: 'growing', label: 'Growing', value: String(growing), note: `planting${growing === 1 ? '' : 's'}`, path: '/plantings' },
  ];

  return (
    <Screen mode="owner" tab="today" fab={<AddMenu />}>
      <Header
        badge={modeBadge(farm.role)}
        title={owner.name ? `Hello, ${firstName(owner.name)}` : 'Today'}
        right={<SyncDot syncing={r.syncing} waiting={r.waiting} refused={refused} online={r.online} syncedAt={r.syncedAt} onPress={() => void r.refresh()} />}
      />
      <OwnerScroll testID="owner-scroll" contentContainerStyle={styles.body}>
        <View style={styles.lineRow}>
          <Text testID="today-line" style={styles.line} numberOfLines={1}>
            {formatDate(todayISO())} · {farm.name}
          </Text>
          <TasksPill tasks={today?.tasks} />
        </View>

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

        {/* Last week's top updaters (winner: badge and the Monday celebration; Owner: who won). */}
        <TopUpdatersCard data={stars} mode="owner" who={`owner.${farm.id}`} />

        {/* Latest updates come with Today's one request; nothing until it is known. */}
        {today ? <LatestUpdates updates={today.updates ?? []} /> : null}

        {/* A new monthly farm review, until it is opened (Owners and Managers). */}
        <FarmReviewRow />

        {/* Planting checks come with Today's one request; the API decides what to ask. */}
        {today?.plantings ? <PlantingChecksCard checks={today.plantings} /> : null}
      </OwnerScroll>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 14, paddingBottom: 110 },
  line: { flexShrink: 1, fontSize: 14, color: c.muted },
  lineRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  section: { gap: 8 },
  note: { fontSize: 12, color: c.muted },
  numbers: { flexDirection: 'row', gap: 10 },
  number: { flex: 1, minWidth: 0, padding: 12, gap: 2, minHeight: 64, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface },
  numberLabel: { fontSize: 12, fontWeight: '600', color: c.muted },
  numberValue: { fontSize: 20, fontWeight: '800', color: c.primary },
  warnRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  warn: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 14, borderRadius: radius.md, backgroundColor: c.warnBg },
  warnText: { flex: 1, fontSize: 15, fontWeight: '600', color: c.warnText },
  close: { width: 44, height: 44, margin: 0 },
});
