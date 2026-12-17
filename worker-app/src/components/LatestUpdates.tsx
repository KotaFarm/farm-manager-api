import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Icon, Surface, Text } from 'react-native-paper';
import { todayISO } from '../lib/draft';
import { formatDate, formatDateTime, formatInr, shiftDate } from '../lib/records/format';
import type { TasksAnswer, TodayUpdate } from '../lib/types';
import { FeatureTip } from './FeatureTip';
import { PhotoImage } from './Photos';
import { ownerColors as c, radius } from './theme';
import { UNKNOWN_PERSON } from './records';
import { Tap } from './ui';

/** What each kind of update says first, its icon, and where tapping it goes. */
const KINDS: Record<TodayUpdate['kind'], { label: string; icon: string }> = {
  sale: { label: 'Sale', icon: 'cash-multiple' },
  harvest: { label: 'Harvest', icon: 'basket' },
  work: { label: 'Work today', icon: 'account-group' },
  photo: { label: 'Photo', icon: 'camera' },
  'task-done': { label: 'Task done', icon: 'check-circle' },
  'task-new': { label: 'New task', icon: 'checkbox-blank-outline' },
};

/** Where an update opens: the sale itself, the harvests, the work log, photos or tasks. */
export function updatePath(u: TodayUpdate): string {
  switch (u.kind) {
    case 'sale':
      return `/sales?sale=${encodeURIComponent(u.entryId ?? '')}`;
    case 'harvest':
      return '/harvests';
    case 'work':
      return '/work';
    case 'photo':
      return '/photos';
    default:
      return '/tasks';
  }
}

/** "Today", "Yesterday", else "15 Dec": the heading over one entry day's updates. */
export function dayHeading(date: string, now = new Date()): string {
  const today = todayISO(now);
  if (date === today) return 'Today';
  if (date === shiftDate(today, -1)) return 'Yesterday';
  return formatDate(date, now);
}

/**
 * The line under an update, which sits under its entry day's heading:
 * "5:40 PM · Sita" when it was added that day. An entry added on a later
 * day (yesterday's harvest saved this morning) says when it was added
 * instead, "added today 10:53 AM · Mohan" / "added 17 Dec, 10:53 AM", so a
 * harvest under Yesterday never looks like today's.
 */
export function updateLine(u: TodayUpdate, now = new Date()): string {
  const when = formatDateTime(u.at, now);
  const time = when.replace(/^[^,]+, /, '');
  const addedOn = todayISO(new Date(u.at));
  const said = addedOn === u.date ? time : addedOn === todayISO(now) ? `added today ${time}` : `added ${when}`;
  return [said, u.by === UNKNOWN_PERSON ? null : u.by].filter(Boolean).join(' · ');
}

/** Updates in the API's order (newest entry day first), split by entry day. */
export function byDay(updates: TodayUpdate[]): { date: string; updates: TodayUpdate[] }[] {
  const days: { date: string; updates: TodayUpdate[] }[] = [];
  for (const u of updates) {
    const last = days[days.length - 1];
    if (last?.date === u.date) last.updates.push(u);
    else days.push({ date: u.date, updates: [u] });
  }
  return days;
}

/**
 * Today's "Latest updates" (Gagan, Dec 2026: "I want latest updates to show
 * first"): sales, harvests, today's work, photo updates and task news,
 * newest first, as the API sends them (`GET /today` → `updates`), under one
 * heading per entry day (Today, Yesterday, 15 Dec), so each line needs only
 * its time (Gagan, Dec 2026: every line said "17 Dec, 10:53 AM IST").
 */
export function LatestUpdates({ updates }: { updates: TodayUpdate[] }) {
  const router = useRouter();
  return (
    <View style={styles.section} testID="latest-updates">
      <Text style={styles.sectionTitle}>Latest updates</Text>
      <FeatureTip id="2026-12-latest-updates" />
      {updates.length ? (
        byDay(updates).map((day) => (
          <View key={day.date} style={styles.day} testID={`updates-${day.date}`}>
            <Text style={styles.dayTitle}>{dayHeading(day.date)}</Text>
            <Surface elevation={1} style={styles.card}>
              {day.updates.map((u) => (
                <UpdateRow key={u.id} u={u} onPress={() => router.push(updatePath(u) as never)} />
              ))}
            </Surface>
          </View>
        ))
      ) : (
        <Surface elevation={1} style={styles.card}>
          <Text style={styles.empty}>Nothing new this week yet. Sales, harvests, work and photos show here as they come in.</Text>
        </Surface>
      )}
    </View>
  );
}

function UpdateRow({ u, onPress }: { u: TodayUpdate; onPress: () => void }) {
  const k = KINDS[u.kind];
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={`${k.label}: ${u.title}${u.amountInr !== null ? `, ${formatInr(u.amountInr)}` : ''}`}
      testID={`update-${u.id}`}
      onPress={onPress}
      style={styles.row}
    >
      {u.photo ? (
        <PhotoImage uri={u.photo} style={styles.thumb} label={`${k.label} photo`} />
      ) : (
        <View style={styles.icon}>
          <Icon source={k.icon} size={18} color={c.primary} />
        </View>
      )}
      <View style={styles.main}>
        <Text style={styles.title} numberOfLines={1}>
          {k.label} · {u.title}
        </Text>
        <Text style={styles.sub} numberOfLines={1}>
          {updateLine(u)}
        </Text>
      </View>
      {u.amountInr !== null ? <Text style={styles.amount}>{formatInr(u.amountInr)}</Text> : null}
    </Tap>
  );
}

/** "6 tasks · 1 late" for the pill on Today; null when tasks aren't for this person. */
export function tasksPillText(tasks: TasksAnswer | null | undefined): { text: string; late: number } | null {
  if (!tasks) return null;
  const open = tasks.data.filter((t) => !t.done);
  const late = open.filter((t) => t.overdue).length;
  if (!open.length) return { text: 'Tasks', late: 0 };
  return { text: `${open.length} task${open.length === 1 ? '' : 's'}`, late };
}

/** The small tasks pill beside the date on Today: open count and late ones; opens Tasks. */
export function TasksPill({ tasks }: { tasks: TasksAnswer | null | undefined }) {
  const router = useRouter();
  const pill = tasksPillText(tasks);
  if (!pill) return null;
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={`Open tasks: ${pill.text}${pill.late ? `, ${pill.late} late` : ''}`}
      testID="tasks-pill"
      onPress={() => router.push('/tasks' as never)}
      style={styles.pill}
    >
      <Icon source="check-circle-outline" size={16} color={c.primary} />
      <Text style={styles.pillText}>{pill.text}</Text>
      {pill.late ? <Text style={styles.pillLate}>· {pill.late} late</Text> : null}
    </Tap>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  sectionTitle: { fontSize: 13, fontWeight: '700', color: c.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  day: { gap: 6 },
  dayTitle: { fontSize: 12, fontWeight: '700', color: c.muted },
  card: { borderRadius: radius.lg, backgroundColor: c.surface, padding: 6, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, minHeight: 52, borderRadius: radius.md },
  icon: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: c.primaryTint, alignItems: 'center', justifyContent: 'center' },
  thumb: { width: 36, height: 36, borderRadius: radius.md },
  main: { flex: 1, gap: 2 },
  title: { fontSize: 14, fontWeight: '700', color: c.text },
  sub: { fontSize: 12, color: c.muted },
  amount: { fontSize: 15, fontWeight: '800', color: c.primary },
  empty: { fontSize: 13, color: c.muted, padding: 8 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: c.primaryTint,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    minHeight: 32,
  },
  pillText: { fontSize: 13, fontWeight: '700', color: c.primary },
  pillLate: { fontSize: 13, fontWeight: '700', color: c.errorText },
});
