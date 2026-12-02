import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { Banner, Button, Header, Heading, Screen, Tap } from '../components/ui';
import { OfflineLine } from '../components/records';
import { TOUCH, ownerColors as colors, radius } from '../components/theme';
import { PERIODS, type Period } from '../lib/harvest';
import { useOwner } from '../lib/owner';
import { tabFor } from '../lib/ownerNav';
import { modeBadge } from '../lib/records/access';
import { LABOUR_GROUPS, formatHours, useLabourReport } from '../lib/useLabourReport';
import type { LabourGroup } from '../lib/types';

/** Owner screen: labour hours (people × hours) by worker, work, field or month. */
export default function ReportsScreen() {
  const router = useRouter();
  const owner = useOwner();
  const [period, setPeriod] = useState<Period>('month');
  const [groupBy, setGroupBy] = useState<LabourGroup>('worker');
  const data = useLabourReport(groupBy, period);

  // Wait for the saved sign-in before deciding (a reload lands here directly).

  if (!owner.ready) return null;

  if (!owner.farm) return <Redirect href="/" />;
  const tab = tabFor(owner.farm, 'hours');
  // A bottom tab (an Admin's Workers / Hours) has no back arrow; opened from More it does.
  const leave = tab === 'menu' ? () => (router.canGoBack() ? router.back() : router.replace('/more')) : undefined;
  const max = Math.max(1, ...(data.report?.groups.map((g) => g.labourHours) ?? []));

  return (
    <Screen mode="owner" tab={tab}>
      <Header badge={modeBadge(owner.farm.role)} title="Hours worked" onBack={leave} />
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.card}>
          <Heading en="Labour hours" hi="मज़दूरी के घंटे" />
          <Chips options={PERIODS} value={period} onChange={setPeriod} />
          <Chips options={LABOUR_GROUPS} value={groupBy} onChange={setGroupBy} />
          {data.error ? (
            <>
              <Banner tone="error">{data.error}</Banner>
              <Button label="Try again" icon="refresh" variant="secondary" onPress={data.refresh} />
            </>
          ) : null}
          {data.offline ? <OfflineLine saved={!!data.report} onPress={() => void data.refresh()} /> : null}
          {data.report ? (
            <>
              <Text testID="labour-total" style={styles.total}>
                {formatHours(data.report.totals.labourHours)} · {data.report.totals.entryCount} entries
              </Text>
              {data.report.groups.map((g) => (
                <View key={g.key} style={styles.group}>
                  <View style={styles.row}>
                    <Text style={styles.rowLabel}>{g.label}</Text>
                    <Text style={styles.rowValue}>{formatHours(g.labourHours)}</Text>
                  </View>
                  <View style={styles.barTrack}>
                    <View style={[styles.bar, { width: `${(g.labourHours / max) * 100}%` }]} />
                  </View>
                </View>
              ))}
              {data.report.groups.length === 0 ? <Text style={styles.muted}>No work recorded in this period.</Text> : null}
            </>
          ) : data.error || data.offline ? null : (
            <Text style={styles.muted}>Loading…</Text>
          )}
          <Text style={styles.muted}>Labour hours = people × hours on each line of work.</Text>
        </View>
      </ScrollView>
    </Screen>
  );
}

function Chips<T extends string>(props: { options: { value: T; en: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <View style={styles.chips}>
      {props.options.map((o) => {
        const on = o.value === props.value;
        return (
          <Tap
            key={o.value}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => props.onChange(o.value)}
            style={[styles.chip, on && styles.chipOn]}
          >
            <Text style={[styles.chipText, on && styles.chipTextOn]}>{o.en}</Text>
          </Tap>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16 },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 10 },
  chips: { flexDirection: 'row', gap: 6 },
  chip: { flex: 1, minHeight: TOUCH, borderRadius: radius.pill, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  chipOn: { borderColor: colors.primary, backgroundColor: colors.primaryTint },
  chipText: { fontSize: 13, fontWeight: '600', color: colors.text },
  chipTextOn: { color: colors.primary },
  total: { fontSize: 20, fontWeight: '800', color: colors.primary },
  group: { gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowLabel: { flex: 1, fontSize: 15, fontWeight: '600', color: colors.text },
  rowValue: { fontSize: 15, fontWeight: '700', color: colors.text },
  barTrack: { height: 8, borderRadius: radius.pill, backgroundColor: colors.primaryTint, overflow: 'hidden' },
  bar: { height: 8, borderRadius: radius.pill, backgroundColor: colors.primary },
  muted: { fontSize: 13, color: colors.muted },
});
