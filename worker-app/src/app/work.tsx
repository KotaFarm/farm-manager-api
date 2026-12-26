import { Redirect, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { AddMenu, OwnerScroll, SectionTabs } from '../components/ownerNav';
import { Muted, OfflineLine, Thumbs, pullToRefresh, recordStyles as rs } from '../components/records';
import { ownerColors as c, radius } from '../components/theme';
import { Banner, Button, Header, Screen } from '../components/ui';
import { whileOpen } from '../lib/liveRefresh';
import { useOwner } from '../lib/owner';
import { fieldSections } from '../lib/ownerNav';
import { modeBadge } from '../lib/records/access';
import { formatDate } from '../lib/records/format';
import { byDay } from '../lib/records/summary';
import { formatHours } from '../lib/useLabourReport';
import { useDrawMore } from '../lib/useDrawMore';
import { useWorkLog } from '../lib/useWorkLog';
import type { ActivityLineView, ActivityView } from '../lib/types';

/** Entries drawn at first; scrolling near the end draws this many more (each brings its photos). */
export const WORK_PAGE = 10;

/** "Weeding · Okra Field · 3 people × 2 h" */
export function lineText(l: ActivityLineView): string {
  const people = l.workerCount === 1 ? '1 person' : `${l.workerCount} people`;
  return [l.activityType.name, l.zone?.name, `${people} × ${formatHours(l.hoursEach)}`].filter(Boolean).join(' · ');
}

/** A day's heading: "9 Dec · 14 h · 3 people" (people = different names that day). */
export function dayLine(day: string, rows: ActivityView[], complete: boolean): string {
  const hours = rows.reduce((sum, r) => sum + r.labourHours, 0);
  const people = new Set(rows.map((r) => r.enteredByLabel)).size;
  if (!complete) return formatDate(day);
  return [formatDate(day), hours ? formatHours(Math.round(hours * 100) / 100) : null, people === 1 ? '1 person' : `${people} people`]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Owner Field → Work (the Field tab opens here; Today's "Today on the farm"
 * card opens it too): every work entry workers and managers saved, newest
 * day first, each with who, the work lines, the note and its photos.
 * Gagan, Dec 2026: "I see harvest, sales, why not see work".
 */
export default function WorkLogScreen() {
  const owner = useOwner();
  const log = useWorkLog(false);
  const { shown, drawMore, onScroll } = useDrawMore(WORK_PAGE);
  const { refresh } = log;

  useFocusEffect(
    useCallback(() => {
      void refresh();
      return whileOpen(refresh);
    }, [refresh]),
  );

  if (!owner.ready) return null;
  if (!owner.farm) return <Redirect href="/" />;
  const entries = log.entries ?? [];
  const days = byDay(entries.slice(0, shown), (a) => a.activityDate);
  // Entries already here but not drawn yet, or on the server's next page.
  const undrawn = shown < entries.length;
  const more = undrawn || log.more;

  return (
    <Screen mode="owner" tab="field" fab={<AddMenu />}>
      <Header badge={modeBadge(owner.farm.role)} title="Field" />
      <OwnerScroll contentContainerStyle={rs.body} refreshControl={pullToRefresh(() => void refresh())} onScroll={onScroll} testID="work-scroll">
        <SectionTabs sections={fieldSections(owner.farm)} current="work" />
        {log.error ? <Banner tone="error">{log.error}</Banner> : null}
        {log.offline ? <OfflineLine saved={!!log.entries} onPress={() => void refresh()} /> : null}
        {log.entries === null ? <Muted>{log.offline ? 'Shows when there is signal.' : 'Loading…'}</Muted> : null}
        {log.entries?.length === 0 ? <Muted>No work saved yet. Workers add it with “Add work”.</Muted> : null}
        {days.map((g, i) => (
          <View key={g.day} style={styles.day} testID={`work-day-${g.day}`}>
            {/* The last day shown may go on in the next page: its totals would be short, so they wait. */}
            <Text style={rs.dayHeader}>{dayLine(g.day, g.rows, !(more && i === days.length - 1))}</Text>
            {g.rows.map((a) => (
              <WorkEntry key={a.id} entry={a} />
            ))}
          </View>
        ))}
        {more && entries.length ? (
          <Button label="Show earlier work" variant="secondary" icon="history" onPress={() => (undrawn ? drawMore() : void log.showEarlier())} busy={log.loadingMore} testID="show-earlier" />
        ) : null}
      </OwnerScroll>
    </Screen>
  );
}

function WorkEntry({ entry }: { entry: ActivityView }) {
  const photos = entry.photos.map((p) => p.url);
  return (
    <View style={styles.card} testID={`work-${entry.id}`}>
      <View style={styles.head}>
        <Text style={styles.who} numberOfLines={1}>
          {entry.enteredByLabel}
        </Text>
        {entry.labourHours ? <Text style={styles.hours}>{formatHours(entry.labourHours)}</Text> : null}
      </View>
      {entry.lines.length === 0 && photos.length ? <Text style={styles.line}>Photo update{entry.photos[0].caption ? ` · ${entry.photos[0].caption}` : ''}</Text> : null}
      {entry.lines.map((l) => (
        <Text key={l.id} style={styles.line}>
          {lineText(l)}
          {l.notes ? <Text style={styles.note}>{` · ${l.notes}`}</Text> : null}
        </Text>
      ))}
      {entry.description ? <Text style={styles.note}>{entry.description}</Text> : null}
      {photos.length ? <Thumbs urls={photos} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  day: { gap: 8 },
  card: { backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, padding: 12, gap: 4 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  who: { flex: 1, fontSize: 16, fontWeight: '700', color: c.text },
  hours: { fontSize: 15, fontWeight: '700', color: c.primary },
  line: { fontSize: 14, color: c.text },
  note: { fontSize: 14, color: c.muted },
});
