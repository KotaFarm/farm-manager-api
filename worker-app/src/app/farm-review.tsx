import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { OfflineLine } from '../components/records';
import { AREA, LEVEL } from '../components/reviewLights';
import { Banner, Button, Header, Screen, Tap } from '../components/ui';
import { ownerColors as colors, radius } from '../components/theme';
import { useOwner } from '../lib/owner';
import { modeBadge } from '../lib/records/access';
import { formatDate } from '../lib/records/format';
import { useFarmReview } from '../lib/useFarmReview';
import type { FarmReviewView } from '../lib/types';

type Crop = NonNullable<FarmReviewView['review']>['crops'][number];

/** Crop groups, best first (keyed by the API's verdicts); a verdict the app doesn't know goes under "Too early". */
const GROUPS: Record<string, { label: string; color: string }> = {
  'grow more': { label: 'Grow more', color: '#2F7A45' },
  keep: { label: 'Keep', color: '#9CC7A8' },
  watch: { label: 'Watch', color: '#D9971E' },
  drop: { label: 'Drop', color: '#C8372D' },
  'too early': { label: 'Too early', color: '#C9CDD9' },
};

export function groupCrops(crops: Crop[]): { label: string; color: string; crops: Crop[] }[] {
  return Object.entries(GROUPS)
    .map(([verdict, g]) => ({ ...g, crops: crops.filter((c) => c.verdict === verdict || (verdict === 'too early' && !GROUPS[c.verdict])) }))
    .filter((g) => g.crops.length);
}

/**
 * More → Reports → Farm review (and Today's row when a new one arrives):
 * the monthly review Claude writes from all the farm's records, photos and
 * soil tests, as status lights and crops grouped by verdict (Gagan, Dec
 * 2026: show the outcome, not tasks or tips). Tap a crop for its line. The
 * full report is the PDF in Documents. Owners and Managers only.
 */
export default function FarmReviewScreen() {
  const router = useRouter();
  const owner = useOwner();
  const data = useFarmReview();
  const [open, setOpen] = useState<string | null>(null);

  if (!owner.ready) return null;
  if (!owner.farm) return <Redirect href="/" />;
  if (!data.allowed) return <Redirect href="/more" />;
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/more'));
  const review = data.view?.review ?? null;

  return (
    <Screen mode="owner" tab="menu">
      <Header badge={modeBadge(owner.farm.role)} title="Farm review" onBack={leave} />
      <ScrollView contentContainerStyle={styles.body}>
        {data.error ? (
          <>
            <Banner tone="error">{data.error}</Banner>
            <Button label="Try again" icon="refresh" variant="secondary" onPress={data.refresh} />
          </>
        ) : null}
        {data.offline ? <OfflineLine saved={!!data.view} onPress={() => void data.refresh()} /> : null}
        {!data.view ? (
          data.error || data.offline ? null : (
            <Text style={styles.muted}>Loading…</Text>
          )
        ) : !review ? (
          <View style={styles.card}>
            <Text style={styles.title}>{data.view.on ? 'No review yet' : 'Farm review is off'}</Text>
            <Text style={styles.text}>
              {data.view.on
                ? 'Early each month Claude reads all the farm’s records, photos and soil tests and the review arrives here.'
                : 'Monthly farm reviews are not turned on for this farm.'}
            </Text>
          </View>
        ) : (
          <>
            <View style={styles.card}>
              <Text style={styles.muted}>{formatDate(review.createdAt.slice(0, 10))}</Text>
              <Text style={styles.headline} testID="review-headline">
                {review.headline}
              </Text>
            </View>
            {review.status.length ? (
              <View style={styles.card} testID="review-lights">
                <Text style={styles.section}>How the farm is doing</Text>
                {review.status.map((l) => (
                  <View key={l.area} style={styles.light} accessible accessibilityLabel={`${AREA[l.area]}: ${LEVEL[l.level].label}. ${l.line}`}>
                    <View style={[styles.dot, { backgroundColor: LEVEL[l.level].color }]} />
                    <View style={styles.lightMain}>
                      <Text style={styles.area}>{AREA[l.area]}</Text>
                      <Text style={styles.muted}>{l.line}</Text>
                    </View>
                    <Text style={styles.level}>{LEVEL[l.level].label}</Text>
                  </View>
                ))}
              </View>
            ) : null}
            {groupCrops(review.crops).map((g) => (
              <View key={g.label} style={[styles.card, styles.group, { borderLeftColor: g.color }]}>
                <Text style={styles.section}>
                  {g.label} · {g.crops.length}
                </Text>
                <View style={styles.crops}>
                  {g.crops.map((c) => (
                    <Tap
                      key={c.cropId}
                      accessibilityRole="button"
                      accessibilityState={{ expanded: open === c.cropId }}
                      testID={`review-crop-${c.cropId}`}
                      onPress={() => setOpen(open === c.cropId ? null : c.cropId)}
                      style={[styles.chip, open === c.cropId && styles.chipOn]}
                    >
                      <Text style={styles.chipText}>{c.name}</Text>
                    </Tap>
                  ))}
                </View>
                {g.crops
                  .filter((c) => c.cropId === open)
                  .map((c) => (
                    <View key={c.cropId} style={styles.detail}>
                      <Text style={styles.text}>{c.line}</Text>
                      {c.detail ? <Text style={styles.muted}>{c.detail}</Text> : null}
                    </View>
                  ))}
              </View>
            ))}
            {review.documentUrl ? <Button label="Full report (PDF)" icon="file" variant="secondary" onPress={() => void Linking.openURL(review.documentUrl as string)} /> : null}
            <Text style={styles.muted}>Written by AI from the farm’s records, photos and lab tests. It can be wrong: check before acting.</Text>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 12, paddingBottom: 40 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    gap: 8,
  },
  group: { borderLeftWidth: 6 },
  title: { fontSize: 18, fontWeight: '800', color: colors.primary },
  headline: { fontSize: 17, fontWeight: '700', color: colors.text },
  section: { fontSize: 14, fontWeight: '800', color: colors.text },
  light: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 4,
  },
  dot: { width: 12, height: 12, borderRadius: 6, marginTop: 4 },
  lightMain: { flex: 1, gap: 1 },
  area: { fontSize: 15, fontWeight: '700', color: colors.text },
  level: { fontSize: 13, fontWeight: '700', color: colors.text },
  crops: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
  },
  chipOn: { borderColor: colors.primary, backgroundColor: colors.primaryTint },
  chipText: { fontSize: 14, color: colors.text },
  detail: { gap: 4, paddingTop: 4 },
  text: { fontSize: 15, color: colors.text },
  muted: { fontSize: 13, color: colors.muted },
});
