import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { OfflineLine } from '../components/records';
import { Banner, Button, Header, Screen, Tap } from '../components/ui';
import { ownerColors as colors, radius } from '../components/theme';
import { formatKg } from '../lib/harvest';
import { useOwner } from '../lib/owner';
import { modeBadge } from '../lib/records/access';
import { perKgLabel } from '../lib/records/format';
import { useSalePrices } from '../lib/useSalePrices';
import type { SalePrices } from '../lib/types';
import { MONTHS, cropName, monthYear, unrecorded } from './harvest-months';

type Crop = SalePrices['crops'][number];

const BAR_HEIGHT = 120;

/** "Best price: Nov, Dec", or why there is none (only thin months so far). */
export function bestPriceLine(crop: Crop): string {
  return crop.best.length ? `Best price: ${crop.best.map((m) => MONTHS[m - 1]).join(', ')}` : 'Not enough sold yet to say';
}

/** "Nov: ₹116/kg · 3 sales · ₹108–120 (2025: ₹100 · 2026: ₹116)"; a thin month says how little was sold. */
export function priceLine(crop: Crop, month: number, missing: Set<number>): string {
  const m = crop.months[month - 1];
  const name = MONTHS[month - 1];
  if (m.perKg === null) return `${name}: ${missing.has(month) ? 'no records yet' : 'no sales'}`;
  const range = m.low !== null && m.high !== null && Math.round(m.low) !== Math.round(m.high) ? ` · ₹${Math.round(m.low)}–${Math.round(m.high)}` : '';
  const thin = m.thin ? ` · only ${formatKg(m.kg)} sold` : '';
  const split = m.years.length > 1 ? ` (${m.years.map((y) => `${y.year}: ₹${Math.round(y.perKg)}`).join(' · ')})` : '';
  return `${name}: ${perKgLabel(m.perKg)} · ${m.count} sale${m.count === 1 ? '' : 's'}${range}${thin}${split}`;
}

/** Share of the crop's top price, 0-1. */
function share(crop: Crop, month: number): number {
  const top = Math.max(0, ...crop.months.map((m) => m.perKg ?? 0));
  const p = crop.months[month - 1].perKg;
  return p !== null && top > 0 ? p / top : 0;
}

/**
 * Sales → tap a crop, or "Prices by month" (Gagan, Dec 2026: "track market
 * price per kg for each crop to keep track which season gives good price";
 * he chose this layout, the same as Best months). On top, the chosen crop's
 * average ₹/kg in each calendar month as bars, the months that paid best
 * dark and named; tap a bar for its line. Months with under 1 kg sold are
 * faint (one small sale can look like a great price). Below, every crop as
 * one strip of twelve months; tap one to chart it. Prices only, never
 * spending or profit. The API works out the prices and the best months.
 */
export default function SalePricesScreen() {
  const router = useRouter();
  const owner = useOwner();
  const data = useSalePrices();
  const { crop: asked } = useLocalSearchParams<{ crop?: string }>();
  const [picked, setPicked] = useState<string | null>(null);
  const [month, setMonth] = useState<number | null>(null);
  const scroll = useRef<{ scrollTo: (o: { y: number; animated: boolean }) => void }>(null);

  if (!owner.ready) return null;
  if (!owner.farm) return <Redirect href="/" />;
  if (!data.allowed) return <Redirect href="/more" />;
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/sales'));
  const view = data.view;
  const crops = view?.crops ?? [];
  const chosen = crops.find((c) => c.cropId === (picked ?? asked)) ?? crops[0];
  const missing = view ? unrecorded(view) : new Set<number>();
  const shown = month ?? chosen?.best[0] ?? null;

  const pick = (c: Crop) => {
    setPicked(c.cropId);
    setMonth(null);
    scroll.current?.scrollTo({ y: 0, animated: true });
  };

  return (
    <Screen mode="owner" tab="sales">
      <Header badge={modeBadge(owner.farm.role)} title="Crop prices" onBack={leave} />
      <ScrollView ref={scroll as never} contentContainerStyle={styles.body} testID="sale-prices-scroll">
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
          <Text style={styles.muted}>No sales with kilograms yet. Prices show here once sales with a weight are added.</Text>
        ) : (
          <>
            <View style={styles.card} testID="price-chart">
              <View style={styles.titleRow}>
                <Text style={styles.title} numberOfLines={1}>
                  {cropName(chosen)}
                </Text>
                <Text style={styles.total}>{perKgLabel(chosen.perKg)}</Text>
              </View>
              <Text style={styles.best} testID="best-price">
                {bestPriceLine(chosen)}
              </Text>
              <Bars crop={chosen} missing={missing} selected={shown} onPick={setMonth} />
              {shown ? (
                <Text style={styles.text} testID="price-line">
                  {priceLine(chosen, shown, missing)}
                </Text>
              ) : null}
            </View>

            <Text style={styles.section}>All crops</Text>
            {view.since ? <Text style={styles.muted}>Average ₹/kg since {monthYear(view.since)}. Dark = best price. Tap a crop.</Text> : null}
            {crops.map((c) => (
              <Tap
                key={c.cropId}
                onPress={() => pick(c)}
                accessibilityRole="button"
                accessibilityLabel={`${c.name}, ${bestPriceLine(c)}`}
                testID={`crop-prices-${c.cropId}`}
              >
                <View style={[styles.row, c.cropId === chosen.cropId && styles.rowOn]}>
                  <View style={styles.titleRow}>
                    <Text style={styles.rowName} numberOfLines={1}>
                      {cropName(c)}
                    </Text>
                    <Text style={styles.rowBest}>{c.best.map((m) => MONTHS[m - 1]).join(', ')}</Text>
                  </View>
                  <Strip crop={c} missing={missing} />
                </View>
              </Tap>
            ))}
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

/** Twelve bars, January first; best months dark with their ₹/kg on top, thin months faint. */
function Bars({ crop, missing, selected, onPick }: { crop: Crop; missing: Set<number>; selected: number | null; onPick: (m: number) => void }) {
  return (
    <View style={styles.bars}>
      {crop.months.map((m) => {
        const best = crop.best.includes(m.month);
        const h = m.perKg !== null ? Math.max(4, Math.round(share(crop, m.month) * BAR_HEIGHT)) : 0;
        return (
          <Tap
            key={m.month}
            onPress={() => onPick(m.month)}
            accessibilityRole="button"
            accessibilityLabel={priceLine(crop, m.month, missing)}
            style={styles.barTap}
            testID={`price-bar-${m.month}`}
          >
            <View style={styles.barCol}>
              <Text style={styles.barValue} numberOfLines={1}>
                {best && m.perKg !== null ? `₹${Math.round(m.perKg)}` : ''}
              </Text>
              <View style={styles.barTrack}>
                {missing.has(m.month) ? (
                  <View style={styles.noRecords} />
                ) : (
                  <View style={[styles.bar, { height: h }, best ? styles.barBest : m.thin ? styles.barThin : null]} />
                )}
              </View>
              <Text style={[styles.barLabel, selected === m.month && styles.barLabelOn]}>{MONTHS[m.month - 1].slice(0, 1)}</Text>
            </View>
          </Tap>
        );
      })}
    </View>
  );
}

/** One row of twelve cells; darker = higher price, best months darkest, thin months faint. */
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
              missing.has(m.month)
                ? styles.cellMissing
                : best
                  ? styles.cellBest
                  : s > 0
                    ? { backgroundColor: colors.primary, opacity: m.thin ? 0.12 : 0.15 + s * 0.35 }
                    : null,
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
  total: { fontSize: 15, fontWeight: '700', color: colors.text },
  best: { fontSize: 16, fontWeight: '700', color: colors.primary },
  bars: { flexDirection: 'row', alignItems: 'flex-end', paddingTop: 4 },
  barTap: { flex: 1 },
  barCol: { alignItems: 'center', gap: 2 },
  barValue: { fontSize: 10, fontWeight: '700', color: colors.text, minHeight: 13 },
  barTrack: { height: BAR_HEIGHT, width: '70%', justifyContent: 'flex-end' },
  bar: { borderRadius: 3, backgroundColor: colors.primary, opacity: 0.35 },
  barBest: { opacity: 1 },
  barThin: { opacity: 0.15 },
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
  cellMissing: { backgroundColor: 'transparent', borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border },
});
