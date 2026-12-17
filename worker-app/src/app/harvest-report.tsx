import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import { Switch, Text } from 'react-native-paper';
import { CalendarSheet } from '../components/Calendar';
import { Chips } from '../components/records';
import { Banner, Button, Header, Screen, Tap, TextLink } from '../components/ui';
import { ownerColors as colors, radius } from '../components/theme';
import { todayISO } from '../lib/draft';
import { leftLine, rangePresets, shareReport, useHarvestReport, type RangePreset, type Shared } from '../lib/harvestReport';
import { useOwner } from '../lib/owner';
import { modeBadge } from '../lib/records/access';
import { formatDate } from '../lib/records/format';
import type { HarvestShare, HarvestShareSaved } from '../lib/types';
import { formatKg } from '../lib/harvest';

/** What the person sees after "Share". */
const SHARED_LINE: Record<Shared, string | null> = {
  shared: null,
  cancelled: null,
  saved: 'Picture saved to your downloads.',
  link: 'Link to the picture shared. It works for about a week.',
};

/**
 * Best months → "Share a harvest report" (Gagan, Dec 2026: "share a
 * report of selected duration for harvest… beautiful… use AI… cap on 10
 * reports per week"). Pick the days (quick picks or From / To), "Make
 * report", and the API answers a picture of that range's harvests: totals,
 * top crops, months, and a few lines Claude writes from the numbers. Share
 * hands the picture to the phone. The API counts 10 a farm a week.
 * "Add the best harvest photos" (on by default, only when the farm has AI
 * on): the API has AI pick up to 3 good photos from those days, or none.
 * The same days with the same records answer the saved report (no AI, not
 * counted). "Saved reports" lists every kept report to open and share
 * again, or delete.
 */
export default function HarvestReportScreen() {
  const router = useRouter();
  const owner = useOwner();
  const data = useHarvestReport();
  const today = todayISO();
  const presets = rangePresets(today);
  const [preset, setPreset] = useState<string | null>('three-months');
  const [from, setFrom] = useState(presets[2].from);
  const [to, setTo] = useState(today);
  const [picking, setPicking] = useState<'from' | 'to' | null>(null);
  const [ratio, setRatio] = useState(0.6);
  const [sharing, setSharing] = useState(false);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const [withPhotos, setWithPhotos] = useState(true);
  const [askedPhotos, setAskedPhotos] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);

  if (!owner.ready) return null;
  if (!owner.farm) return <Redirect href="/" />;
  if (!data.allowed) return <Redirect href="/harvest-months" />;
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/harvest-months'));
  const report = data.report;
  // Photos are picked by AI, so the switch shows only where the farm has it.
  const photosOn = !!data.status?.ai && withPhotos;

  const pickPreset = (v: string | null) => {
    // Never null: the chips have no "clear".
    const p = presets.find((x) => x.value === v) as RangePreset;
    setPreset(p.value);
    setFrom(p.from);
    setTo(p.to);
  };
  const pickDay = (iso: string) => {
    if (picking === 'from') {
      setFrom(iso);
      if (iso > to) setTo(iso);
    } else {
      setTo(iso);
      if (iso < from) setFrom(iso);
    }
    setPreset(null);
    setPicking(null);
  };
  const share = async (r: HarvestShare) => {
    setSharing(true);
    setShareNote(null);
    try {
      setShareNote(SHARED_LINE[await shareReport(r)]);
    } catch {
      setShareNote('Couldn’t share the picture. Check the signal and try again.');
    } finally {
      setSharing(false);
    }
  };

  return (
    <Screen mode="owner" tab="harvest">
      <Header badge={modeBadge(owner.farm.role)} title="Harvest report" onBack={leave} />
      <ScrollView contentContainerStyle={styles.body} testID="harvest-report-scroll">
        <Text style={styles.muted}>Pick the days. The app makes a picture of their harvests to share on WhatsApp or anywhere.</Text>
        <Chips options={presets} value={preset} onChange={pickPreset} />
        <View style={styles.days}>
          <DayRow label="From" value={from} onPress={() => setPicking('from')} />
          <DayRow label="To" value={to} onPress={() => setPicking('to')} />
        </View>
        {data.status?.ai ? (
          <View style={styles.switchRow}>
            <View style={styles.switchText}>
              <Text style={styles.switchLabel}>Add the best harvest photos</Text>
              <Text style={styles.muted}>AI picks up to 3 good photos from these days and leaves out poor ones.</Text>
            </View>
            <Switch testID="photos-switch" accessibilityLabel="Add the best harvest photos" value={withPhotos} color={colors.primary} onValueChange={setWithPhotos} />
          </View>
        ) : null}
        <Button
          label={report ? 'Make a new report' : 'Make report'}
          icon="image"
          variant={report ? 'secondary' : 'primary'}
          busy={data.busy}
          // Never disabled when the week's reports are used up: the same days with the same records
          // answer the saved report, which isn't counted; anything new gets the API's "more from Monday".
          onPress={() => {
            setAskedPhotos(photosOn);
            void data.make(from, to, photosOn);
          }}
          testID="make-report"
        />
        {data.status ? (
          <Text style={styles.muted} testID="reports-left">
            {leftLine(data.status)}
            {data.status.ai ? ' · words written with AI' : ''}
          </Text>
        ) : null}
        {data.busy ? <Text style={styles.muted}>Making the picture… this takes a few seconds.</Text> : null}
        {data.error ? <Banner tone="error">{data.error}</Banner> : null}

        {report ? (
          <View style={styles.card} testID="report-card">
            <Image
              source={{ uri: report.url }}
              style={[styles.picture, { aspectRatio: ratio }]}
              resizeMode="contain"
              accessibilityLabel={`${report.title}: ${report.headline}`}
              onLoad={(e) => {
                const s = e.nativeEvent?.source;
                if (s?.width && s?.height) setRatio(s.width / s.height);
              }}
            />
            {report.cached ? (
              <Text style={styles.muted} testID="report-cached">
                A saved report for these days. Not counted in this week’s reports.
              </Text>
            ) : null}
            {askedPhotos && report.photos === 0 ? (
              <Text style={styles.muted} testID="no-photos">
                No photo from these days was good enough to add.
              </Text>
            ) : null}
            <Button label="Share" busy={sharing} onPress={() => void share(report)} testID="share-report" />
            {shareNote ? <Text style={styles.muted}>{shareNote}</Text> : null}
          </View>
        ) : null}

        {data.saved?.length ? (
          <View style={styles.saved} testID="saved-reports">
            <Text style={styles.savedTitle}>Saved reports</Text>
            {data.saved.map((r) => (
              <SavedRow
                key={r.id}
                report={r}
                confirming={confirming === r.id}
                onOpen={() => {
                  setAskedPhotos(false);
                  setShareNote(null);
                  data.open(r);
                }}
                onDelete={() => {
                  if (confirming !== r.id) return setConfirming(r.id);
                  setConfirming(null);
                  void data.remove(r);
                }}
              />
            ))}
          </View>
        ) : null}
      </ScrollView>
      <CalendarSheet
        visible={picking !== null}
        value={picking === 'from' ? from : to}
        max={today}
        onPick={pickDay}
        onClose={() => setPicking(null)}
      />
    </Screen>
  );
}

function SavedRow(props: { report: HarvestShareSaved; confirming: boolean; onOpen: () => void; onDelete: () => void }) {
  const r = props.report;
  const extra = [formatKg(r.weightKg), r.photos ? `${r.photos} photo${r.photos === 1 ? '' : 's'}` : null, `made ${formatDate(r.madeOn)}`].filter(Boolean).join(' · ');
  return (
    <View style={styles.savedRow}>
      <Tap onPress={props.onOpen} accessibilityRole="button" accessibilityLabel={`Open ${r.title}, ${formatDate(r.from)} to ${formatDate(r.to)}`} style={styles.savedOpen} testID={`saved-${r.id}`}>
        <View>
          <Text style={styles.dayValue}>{r.title}</Text>
          <Text style={styles.muted}>
            {formatDate(r.from)} – {formatDate(r.to)}
          </Text>
          <Text style={styles.muted}>{extra}</Text>
        </View>
      </Tap>
      <TextLink label={props.confirming ? 'Delete for good?' : 'Delete'} danger={props.confirming} onPress={props.onDelete} />
    </View>
  );
}

function DayRow(props: { label: string; value: string; onPress: () => void }) {
  return (
    <Tap onPress={props.onPress} accessibilityRole="button" accessibilityLabel={`${props.label}: ${formatDate(props.value)}. Change`} style={styles.day} testID={`day-${props.label.toLowerCase()}`}>
      <View>
        <Text style={styles.dayLabel}>{props.label}</Text>
        <Text style={styles.dayValue}>{formatDate(props.value)}</Text>
      </View>
    </Tap>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 12, paddingBottom: 40 },
  muted: { fontSize: 13, color: colors.muted },
  days: { flexDirection: 'row', gap: 10 },
  day: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  dayLabel: { fontSize: 12, color: colors.muted },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  switchText: { flex: 1, gap: 2 },
  switchLabel: { fontSize: 15, fontWeight: '600', color: colors.text },
  dayValue: { fontSize: 16, fontWeight: '700', color: colors.text },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 10,
    gap: 10,
  },
  saved: { gap: 8, marginTop: 8 },
  savedTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  savedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingLeft: 12,
  },
  savedOpen: { flex: 1, paddingVertical: 10 },
  picture: { width: '100%', borderRadius: radius.md, backgroundColor: colors.border },
});
