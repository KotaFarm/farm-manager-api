import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Icon, Surface, Text } from 'react-native-paper';
import { todayISO } from '../lib/draft';
import { formatDateTime, formatInr } from '../lib/records/format';
import type { TasksAnswer, TodayUpdate } from '../lib/types';
import { FeatureTip } from './FeatureTip';
import { PhotoImage } from './Photos';
import { ownerColors as c, radius } from './theme';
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

/** "5:40 PM · Sita" today; "15 Dec, 5:40 PM · Sita" on an earlier day. */
export function updateLine(u: TodayUpdate, now = new Date()): string {
  const when = formatDateTime(u.at, now);
  const time = u.date === todayISO(now) ? when.replace(/^[^,]+, /, '') : when;
  return [time, u.by].filter(Boolean).join(' · ');
}

/**
 * Today's "Latest updates" (Gagan, Dec 2026: "I want latest updates to show
 * first"): sales, harvests, today's work, photo updates and task news in one
 * list, newest first, as the API sends them (`GET /today` → `updates`).
 */
export function LatestUpdates({ updates }: { updates: TodayUpdate[] }) {
  const router = useRouter();
  return (
    <View style={styles.section} testID="latest-updates">
      <Text style={styles.sectionTitle}>Latest updates</Text>
      <FeatureTip id="2026-12-latest-updates" />
      <Surface elevation={1} style={styles.card}>
        {updates.length ? (
          updates.map((u) => {
            const k = KINDS[u.kind];
            return (
              <Tap
                key={u.id}
                accessibilityRole="button"
                accessibilityLabel={`${k.label}: ${u.title}${u.amountInr !== null ? `, ${formatInr(u.amountInr)}` : ''}`}
                testID={`update-${u.id}`}
                onPress={() => router.push(updatePath(u) as never)}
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
          })
        ) : (
          <Text style={styles.empty}>Nothing new this week yet. Sales, harvests, work and photos show here as they come in.</Text>
        )}
      </Surface>
    </View>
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
