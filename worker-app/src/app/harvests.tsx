import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { AddFab, SectionTabs } from '../components/ownerNav';
import { OfflineLine } from '../components/records';
import { Banner, Header, Heading, Screen, Tap } from '../components/ui';
import { fieldSections } from '../lib/ownerNav';
import { modeBadge } from '../lib/records/access';
import { TOUCH, ownerColors as colors, radius } from '../components/theme';
import { PERIODS, formatKg, gradeLabel, type Period } from '../lib/harvest';
import { useOwner } from '../lib/owner';
import { farmCan } from '../lib/permissions';
import { useHarvests } from '../lib/useHarvests';
import type { HarvestView } from '../lib/types';

/** Owner screen: harvest totals by crop, recent harvests, add or delete. */
export default function HarvestsScreen() {
  const router = useRouter();
  const owner = useOwner();
  const [period, setPeriod] = useState<Period>('month');
  const data = useHarvests(period, false);
  const { refresh } = data;

  // Back from Add Harvest: show the new one.
  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  if (!owner.farm) return <Redirect href="/" />;
  const canDelete = farmCan(owner.farm, 'field:write');

  return (
    <Screen
      mode="owner"
      tab="field"
      fab={farmCan(owner.farm, 'field:write') ? <AddFab label="Harvest" onPress={() => router.push('/owner-add-harvest')} testID="add-harvest" /> : null}
    >
      <Header badge={modeBadge(owner.farm.role)} title="Harvests" />
      <ScrollView contentContainerStyle={styles.body}>
        <SectionTabs sections={fieldSections(owner.farm)} current="harvests" />
        {data.error ? <Banner tone="error">{data.error}</Banner> : null}
        {data.offline ? <OfflineLine saved={!!data.recent} onPress={() => void refresh()} /> : null}

        {farmCan(owner.farm, 'field:read') ? (
          <View style={styles.card}>
            <Heading en="Totals by crop" hi="फसल अनुसार कुल" />
            <View style={styles.periods}>
              {PERIODS.map((p) => {
                const on = p.value === period;
                return (
                  <Tap
                    key={p.value}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    onPress={() => setPeriod(p.value)}
                    style={[styles.period, on && styles.periodOn]}
                  >
                    <Text style={[styles.periodText, on && styles.periodTextOn]}>{p.en}</Text>
                  </Tap>
                );
              })}
            </View>
            {data.report ? (
              <>
                <Text testID="harvest-total" style={styles.total}>
                  {formatKg(data.report.totals.weightKg)} · {data.report.totals.count} harvests
                </Text>
                {data.report.groups.map((g) => (
                  <View key={g.key} style={styles.row}>
                    <Text style={styles.rowLabel}>{g.label}</Text>
                    <Text style={styles.rowMeta}>×{g.count}</Text>
                    <Text style={styles.rowValue}>{formatKg(g.weightKg)}</Text>
                  </View>
                ))}
                {data.report.groups.length === 0 ? <Text style={styles.muted}>No harvests in this period.</Text> : null}
              </>
            ) : (
              <Text style={styles.muted}>{data.offline ? 'Shows when there is signal.' : 'Loading…'}</Text>
            )}
          </View>
        ) : null}

        <View style={styles.section}>
          <Heading en="Recent harvests" hi="हाल की तुड़ाई" />
          {data.recent?.length === 0 ? <Text style={styles.muted}>Nothing yet.</Text> : null}
          {data.recent?.map((h) => (
            <HarvestRow key={h.id} harvest={h} onDelete={canDelete ? data.remove : undefined} />
          ))}
        </View>
      </ScrollView>
    </Screen>
  );
}

/** onDelete is left out for people who may not fix entries (no entries.edit). */
function HarvestRow({
  harvest: h,
  onDelete,
}: {
  harvest: HarvestView;
  onDelete?: (id: string) => Promise<string | null>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const grade = gradeLabel(h.quality);

  async function remove() {
    const message = await (onDelete as (id: string) => Promise<string | null>)(h.id);
    setError(message);
    setConfirming(false);
  }

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={styles.rowLabel}>
          {h.harvestDate.slice(0, 10)} · {h.crop.name}
        </Text>
        <Text style={styles.rowValue}>{formatKg(h.weightKg)}</Text>
      </View>
      <Text style={styles.muted}>
        {[grade && `Grade: ${grade}`, `By ${h.enteredByLabel}`, h.photos.length ? `${h.photos.length} photo` : null]
          .filter(Boolean)
          .join(' · ')}
      </Text>
      {h.notes ? <Text style={styles.note}>{h.notes}</Text> : null}
      {error ? <Banner tone="error">{error}</Banner> : null}
      {!onDelete ? null : confirming ? (
        <View style={styles.confirm}>
          <Tap accessibilityRole="button" onPress={remove} style={styles.link}>
            <Text style={styles.danger}>Yes, delete</Text>
          </Tap>
          <Tap accessibilityRole="button" onPress={() => setConfirming(false)} style={styles.link}>
            <Text style={styles.linkText}>Cancel</Text>
          </Tap>
        </View>
      ) : (
        <Tap
          accessibilityRole="button"
          accessibilityLabel={`Delete ${h.crop.name} ${h.harvestDate.slice(0, 10)}`}
          onPress={() => setConfirming(true)}
          style={styles.link}
        >
          <Text style={styles.danger}>Delete</Text>
        </Tap>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16, paddingBottom: 96 },
  section: { gap: 10 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    gap: 6,
  },
  periods: { flexDirection: 'row', gap: 6 },
  period: {
    flex: 1,
    minHeight: TOUCH,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  periodOn: { borderColor: colors.primary, backgroundColor: colors.primaryTint },
  periodText: { fontSize: 13, fontWeight: '600', color: colors.text },
  periodTextOn: { color: colors.primary },
  total: { fontSize: 20, fontWeight: '800', color: colors.primary },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowLabel: { flex: 1, fontSize: 15, fontWeight: '600', color: colors.text },
  rowMeta: { fontSize: 13, color: colors.muted },
  rowValue: { fontSize: 15, fontWeight: '700', color: colors.text },
  muted: { fontSize: 13, color: colors.muted },
  note: { fontSize: 14, color: colors.text },
  confirm: { flexDirection: 'row', gap: 16 },
  link: { minHeight: TOUCH, justifyContent: 'center', alignSelf: 'flex-start' },
  linkText: { fontSize: 14, fontWeight: '700', color: colors.primary },
  danger: { fontSize: 14, fontWeight: '700', color: colors.errorText },
});
