import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { FeatureTip } from '../components/FeatureTip';
import { OfflineLine, Segmented } from '../components/records';
import { Banner, Button, Header, Screen, Tap } from '../components/ui';
import { ownerColors as colors, radius } from '../components/theme';
import { formatKg } from '../lib/harvest';
import { cropParts } from '../lib/lang';
import { useOwner } from '../lib/owner';
import { farmCan } from '../lib/permissions';
import { modeBadge } from '../lib/records/access';
import { useHarvestMonths } from '../lib/useHarvestMonths';
import type { HarvestMonths } from '../lib/types';

type Crop = HarvestMonths['crops'][number];

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const BAR_HEIGHT = 120;
const LAYOUTS = [
  { value: 'chart', en: 'By crop' },
  { value: 'grid', en: 'Grid' },
];

/** A grid cell's kilograms, short: "64", "6.3", "0.2". */
export function shortKg(kg: number): string {
  return kg >= 10 ? String(Math.round(kg)) : String(Math.round(kg * 10) / 10);
}

/** "Feb 2026" from `2026-02`. */
export function monthYear(ym: string): string {
  const [y, m] = ym.split('-');
  return `${MONTHS[Number(m) - 1]} ${y}`;
}

/**
 * Months no harvest could have been recorded in: with one year of records,
 * the months before the first one (Kovana started in Feb 2026, so January
 * is "no records", not "nothing grew").
 */
export function unrecorded(view: Pick<HarvestMonths, 'since' | 'years'>): Set<number> {
  if (!view.since || view.years.length > 1) return new Set();
  const first = Number(view.since.slice(5, 7));
  return new Set(Array.from({ length: first - 1 }, (_, i) => i + 1));
}

/** "Best: Dec, Nov", or why there is none. */
export function bestLine(crop: Crop): string {
  return crop.best.length ? `Best: ${crop.best.map((m) => MONTHS[m - 1]).join(', ')}` : 'No harvests yet';
}

/** "Jul: 24.4 kg · 11 harvests (2025: 1.1 kg · 2026: 23.3 kg)" */
export function monthLine(crop: Crop, month: number, missing: Set<number>): string {
  const m = crop.months[month - 1];
  if (!m.weightKg) return `${MONTHS[month - 1]}: ${missing.has(month) ? 'no records yet' : 'no harvest'}`;
  const split = m.years.length > 1 ? ` (${m.years.map((y) => `${y.year}: ${formatKg(y.weightKg)}`).join(' · ')})` : '';
  return `${MONTHS[month - 1]}: ${formatKg(m.weightKg)} · ${m.count} harvest${m.count === 1 ? '' : 's'}${split}`;
}

/**
 * Harvest → "Best months by crop", or tap a crop on the Harvest summary
 * (Gagan, Dec 2026: "make it clickable per crop so we know which months
 * are most productive"). On top, the chosen crop's twelve months as bars,
 * best months dark and named; tap a bar for its kilograms (split by year
 * once there are two). Below, every crop as one strip of twelve months,
 * so seasons show at a glance; tap one to chart it. All time, logged
 * harvests only; the API picks the best months. "Grid" switches to every
 * crop × month with its kilograms (Gagan chose both, Dec 2026).
 */
export default function HarvestMonthsScreen() {
  const router = useRouter();
  const owner = useOwner();
  const data = useHarvestMonths();
  const { crop: asked } = useLocalSearchParams<{ crop?: string }>();
  const [picked, setPicked] = useState<string | null>(null);
  const [month, setMonth] = useState<number | null>(null);
  const [layout, setLayout] = useState('chart');
  const scroll = useRef<{ scrollTo: (o: { y: number; animated: boolean }) => void }>(null);

  if (!owner.ready) return null;
  if (!owner.farm) return <Redirect href="/" />;
  if (!data.allowed) return <Redirect href="/more" />;
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/harvests'));
  const view = data.view;
  const crops = view?.crops ?? [];
  const chosen = crops.find((c) => c.cropId === (picked ?? asked)) ?? crops[0];
  const missing = view ? unrecorded(view) : new Set<number>();
  const shown = month ?? chosen?.best[0] ?? null;

  const pick = (c: Crop) => {
    setLayout('chart');
    setPicked(c.cropId);
    setMonth(null);
    scroll.current?.scrollTo({ y: 0, animated: true });
  };

  return (
    <Screen mode="owner" tab="harvest">
      <Header badge={modeBadge(owner.farm.role)} title="Best months" onBack={leave} />
      <ScrollView ref={scroll as never} contentContainerStyle={styles.body} testID="harvest-months-scroll">
        {data.error ? (
          <>
            <Banner tone="error">{data.error}</Banner>
            <Button label="Try again" icon="refresh" variant="secondary" onPress={data.refresh} />
          </>
        ) : null}
        {data.offline ? <OfflineLine saved={!!view} onPress={() => void data.refresh()} /> : null}
        {!view ? (
          data.error || data.offline ? null : (
            <Text style={styles.muted}>Loading…</Text>
          )
        ) : !chosen ? (
          <Text style={styles.muted}>No harvests yet. Best months show here once harvests are added.</Text>
        ) : (
          <>
            {farmCan(owner.farm, 'field:write') ? (
              <>
                <Button label="Share a harvest report" icon="image" variant="secondary" onPress={() => router.push('/harvest-report')} testID="open-harvest-report" />
                <FeatureTip id="2026-12-harvest-report" />
              </>
            ) : null}
            <Segmented options={LAYOUTS} value={layout} onChange={setLayout} />
            {layout === 'grid' ? (
              <Grid crops={crops} missing={missing} since={view.since} onPick={pick} />
            ) : (
              <>
                <View style={styles.card} testID="month-chart">
                  <View style={styles.titleRow}>
                    <Text style={styles.title} numberOfLines={1}>
                      {cropParts(chosen.name, chosen.localName, true).main}
                      {chosen.localName ? <Text style={styles.local}> · {chosen.name}</Text> : null}
                    </Text>
                    <Text style={styles.total}>{formatKg(chosen.weightKg)}</Text>
                  </View>
                  <Text style={styles.best} testID="best-months">
                    {bestLine(chosen)}
                  </Text>
                  <Bars crop={chosen} missing={missing} selected={shown} onPick={setMonth} />
                  {shown ? (
                    <Text style={styles.text} testID="month-line">
                      {monthLine(chosen, shown, missing)}
                    </Text>
                  ) : null}
                </View>

                <Text style={styles.section}>All crops</Text>
                {view.since ? <Text style={styles.muted}>Harvests since {monthYear(view.since)}. Dark = best months. Tap a crop.</Text> : null}
                {crops.map((c) => (
                  <Tap
                    key={c.cropId}
                    onPress={() => pick(c)}
                    accessibilityRole="button"
                    accessibilityLabel={`${c.name}, ${bestLine(c)}`}
                    testID={`crop-months-${c.cropId}`}
                  >
                    <View style={[styles.row, c.cropId === chosen.cropId && styles.rowOn]}>
                      <View style={styles.titleRow}>
                        <Text style={styles.rowName} numberOfLines={1}>
                          {cropName(c)}
                        </Text>
                        <Text style={styles.rowBest}>{bestLine(c).replace('Best: ', '')}</Text>
                      </View>
                      <Strip crop={c} missing={missing} />
                    </View>
                  </Tap>
                ))}
              </>
            )}
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

/** "भिंडी · Okra": Hindi first, like every crop on owner screens. */
export function cropName(c: Pick<Crop, 'name' | 'localName'>): string {
  const p = cropParts(c.name, c.localName, true);
  return p.second ? `${p.main} · ${p.second}` : p.main;
}

/** Share of the crop's top month, 0-1. */
function share(crop: Crop, month: number): number {
  const top = Math.max(...crop.months.map((m) => m.weightKg));
  return top > 0 ? crop.months[month - 1].weightKg / top : 0;
}

/** Twelve bars, January first; best months dark with their kilograms on top. */
function Bars({ crop, missing, selected, onPick }: { crop: Crop; missing: Set<number>; selected: number | null; onPick: (m: number) => void }) {
  return (
    <View style={styles.bars}>
      {crop.months.map((m) => {
        const best = crop.best.includes(m.month);
        const h = m.weightKg > 0 ? Math.max(4, Math.round(share(crop, m.month) * BAR_HEIGHT)) : 0;
        return (
          <Tap
            key={m.month}
            onPress={() => onPick(m.month)}
            accessibilityRole="button"
            accessibilityLabel={monthLine(crop, m.month, missing)}
            style={styles.barTap}
            testID={`bar-${m.month}`}
          >
            <View style={styles.barCol}>
              <Text style={styles.barKg} numberOfLines={1}>
                {best ? Math.round(m.weightKg) : ''}
              </Text>
              <View style={styles.barTrack}>
                {missing.has(m.month) ? <View style={styles.noRecords} /> : <View style={[styles.bar, { height: h }, best ? styles.barBest : null]} />}
              </View>
              <Text style={[styles.barLabel, selected === m.month && styles.barLabelOn]}>{MONTHS[m.month - 1].slice(0, 1)}</Text>
            </View>
          </Tap>
        );
      })}
    </View>
  );
}

/**
 * Option B (Gagan, Dec 2026: "Both"): every crop × month with its
 * kilograms, darker = more, best months darkest. Tap a row to chart it.
 */
function Grid({ crops, missing, since, onPick }: { crops: Crop[]; missing: Set<number>; since: string | null; onPick: (c: Crop) => void }) {
  return (
    <View style={styles.card} testID="month-grid">
      <Text style={styles.muted}>Kilograms per month{since ? ` since ${monthYear(since)}` : ''}. Darker = more. Tap a crop.</Text>
      <View style={styles.gridRow}>
        <View style={styles.gridName} />
        {MONTHS.map((m) => (
          <Text key={m} style={styles.gridHead}>
            {m.slice(0, 1)}
          </Text>
        ))}
      </View>
      {crops.map((c) => (
        <Tap key={c.cropId} onPress={() => onPick(c)} accessibilityRole="button" accessibilityLabel={`${c.name} in the grid`} testID={`grid-${c.cropId}`}>
          <View style={styles.gridRow}>
            <Text style={styles.gridName} numberOfLines={1}>
              {c.localName ?? c.name}
            </Text>
            {c.months.map((m) => {
              const s = share(c, m.month);
              const best = c.best.includes(m.month);
              return (
                <View
                  key={m.month}
                  style={[
                    styles.gridCell,
                    missing.has(m.month) ? styles.cellMissing : best ? styles.cellBest : s > 0 ? { backgroundColor: colors.primaryTint } : null,
                  ]}
                >
                  <Text style={[styles.gridKg, best && styles.gridKgBest]} numberOfLines={1}>
                    {m.weightKg ? shortKg(m.weightKg) : ''}
                  </Text>
                </View>
              );
            })}
          </View>
        </Tap>
      ))}
    </View>
  );
}

/** One row of twelve cells; darker = more kilograms, best months darkest. */
function Strip({ crop, missing }: { crop: Crop; missing: Set<number> }) {
  return (
    <View style={styles.strip}>
      {crop.months.map((m) => {
        const s = share(crop, m.month);
        const best = crop.best.includes(m.month);
        return (
          <View
            key={m.month}
            style={[
              styles.cell,
              missing.has(m.month) ? styles.cellMissing : best ? styles.cellBest : s > 0 ? { backgroundColor: colors.primary, opacity: 0.15 + s * 0.35 } : null,
            ]}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 10, paddingBottom: 40 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    gap: 8,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontSize: 18, fontWeight: '800', color: colors.text },
  local: { fontSize: 15, fontWeight: '400', color: colors.muted },
  total: { fontSize: 15, fontWeight: '700', color: colors.text },
  best: { fontSize: 16, fontWeight: '700', color: colors.primary },
  bars: { flexDirection: 'row', alignItems: 'flex-end', paddingTop: 4 },
  barTap: { flex: 1 },
  barCol: { alignItems: 'center', gap: 2 },
  barKg: { fontSize: 10, fontWeight: '700', color: colors.text, minHeight: 13 },
  barTrack: { height: BAR_HEIGHT, width: '70%', justifyContent: 'flex-end' },
  bar: { borderRadius: 3, backgroundColor: colors.primary, opacity: 0.35 },
  barBest: { opacity: 1 },
  noRecords: { height: BAR_HEIGHT, borderRadius: 3, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border },
  barLabel: { fontSize: 12, color: colors.muted },
  barLabelOn: { color: colors.text, fontWeight: '800' },
  text: { fontSize: 14, color: colors.text },
  section: { fontSize: 14, fontWeight: '800', color: colors.text, marginTop: 6 },
  muted: { fontSize: 13, color: colors.muted },
  row: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 6,
  },
  rowOn: { borderColor: colors.primary },
  rowName: { flex: 1, fontSize: 15, fontWeight: '700', color: colors.text },
  rowBest: { fontSize: 13, fontWeight: '700', color: colors.primary },
  strip: { flexDirection: 'row', gap: 2 },
  cell: { flex: 1, height: 10, borderRadius: 2, backgroundColor: colors.border, opacity: 0.5 },
  cellBest: { backgroundColor: colors.primary, opacity: 1 },
  gridRow: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 28 },
  gridName: { width: 58, fontSize: 12, fontWeight: '700', color: colors.text },
  gridHead: { flex: 1, textAlign: 'center', fontSize: 11, color: colors.muted },
  gridCell: { flex: 1, height: 26, borderRadius: 3, backgroundColor: '#F0F1F6', alignItems: 'center', justifyContent: 'center' },
  gridKg: { fontSize: 9, color: colors.text },
  gridKgBest: { color: colors.surface, fontWeight: '700' },
  cellMissing: { backgroundColor: 'transparent', borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border },
});
