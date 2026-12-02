import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { AddFab, SectionTabs, OwnerScroll } from '../components/ownerNav';
import { Chips, EditSheet, Muted, OfflineLine, RecordCard, Thumbs, pullToRefresh, recordStyles as rs, useSavedNotice } from '../components/records';
import { Banner, Header, Screen, Tap } from '../components/ui';
import { fieldSections } from '../lib/ownerNav';
import { modeBadge } from '../lib/records/access';
import { TOUCH, ownerColors as colors } from '../components/theme';
import { PERIODS, formatKg, gradeLabel, type Period } from '../lib/harvest';
import { formatDate } from '../lib/records/format';
import { byDay } from '../lib/records/summary';
import { useOwner } from '../lib/owner';
import { farmCan } from '../lib/permissions';
import { useHarvests } from '../lib/useHarvests';
import type { HarvestView } from '../lib/types';

/** Owner screen, laid out like Sales: period, a light total card with the top crops, then harvests by day. Tap one for details. */
export default function HarvestsScreen() {
  const router = useRouter();
  const owner = useOwner();
  const [period, setPeriod] = useState<Period>('month');
  const [open, setOpen] = useState<HarvestView | null>(null);
  const data = useHarvests(period, false);
  const { refresh } = data;
  const { notify, notice } = useSavedNotice();

  // Back from Add Harvest: show the new one.
  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  // Wait for the saved sign-in before deciding (a reload lands here directly).
  if (!owner.ready) return null;
  if (!owner.farm) return <Redirect href="/" />;
  const canDelete = farmCan(owner.farm, 'field:write');
  const report = data.report;

  return (
    <Screen
      mode="owner"
      tab="field"
      fab={canDelete ? <AddFab label="Harvest" onPress={() => router.push('/owner-add-harvest')} testID="add-harvest" /> : null}
    >
      <Header badge={modeBadge(owner.farm.role)} title="Harvests" />
      <OwnerScroll contentContainerStyle={rs.body} refreshControl={pullToRefresh(() => void refresh())} testID="harvests-scroll">
        <SectionTabs sections={fieldSections(owner.farm)} current="harvests" />
        {data.error ? <Banner tone="error">{data.error}</Banner> : null}
        {data.offline ? <OfflineLine saved={!!data.recent} onPress={() => void refresh()} /> : null}

        {farmCan(owner.farm, 'field:read') ? (
          <>
            <Chips row label="Period" options={PERIODS.map((p) => ({ value: p.value, en: p.en }))} value={period} onChange={(v) => v && setPeriod(v as Period)} />
            <View style={rs.summary} testID="harvest-summary">
              <Text style={rs.summaryLabel}>Harvested</Text>
              {report ? (
                <>
                  <Text testID="harvest-total" style={rs.summaryValue}>
                    {formatKg(report.totals.weightKg)}
                  </Text>
                  <Text style={rs.summaryMeta}>
                    {report.totals.count} harvest{report.totals.count === 1 ? '' : 's'}
                  </Text>
                  {report.groups.slice(0, 5).map((g) => (
                    <View key={g.key} style={styles.group}>
                      <View style={rs.summaryRow}>
                        <Text style={rs.summaryRowLabel}>
                          {g.label} <Text style={styles.count}>×{g.count}</Text>
                        </Text>
                        <Text style={rs.summaryRowValue}>{formatKg(g.weightKg)}</Text>
                      </View>
                      <View style={[rs.bar, { width: `${Math.max(4, Math.round((g.weightKg / Math.max(report.totals.weightKg, 0.001)) * 100))}%` }]} />
                    </View>
                  ))}
                  {report.groups.length === 0 ? <Muted>No harvests in this period.</Muted> : null}
                </>
              ) : (
                <Muted>{data.offline ? 'Shows when there is signal.' : 'Loading…'}</Muted>
              )}
            </View>
          </>
        ) : null}

        {data.recent?.length === 0 ? <Muted>Nothing yet.</Muted> : null}
        {byDay(data.recent ?? [], (h) => h.harvestDate).map((g) => (
          <View key={g.day} style={styles.group}>
            <Text style={rs.dayHeader}>{formatDate(g.day)}</Text>
            {g.rows.map((h) => (
              <RecordCard key={h.id} title={h.crop.name} subtitle={harvestLine(h)} value={formatKg(h.weightKg)} onPress={() => setOpen(h)} />
            ))}
          </View>
        ))}
      </OwnerScroll>
      <EditSheet visible={!!open} title={open ? `${open.crop.name} · ${formatKg(open.weightKg)}` : ''} onClose={() => setOpen(null)}>
        {open ? (
          <HarvestDetails
            harvest={open}
            onDelete={
              canDelete
                ? async () => {
                    const error = await data.remove(open.id);
                    if (!error) {
                      setOpen(null);
                      notify('Harvest deleted');
                    }
                    return error;
                  }
                : undefined
            }
          />
        ) : null}
      </EditSheet>
      {notice}
    </Screen>
  );
}

/** "Grade: High · By Ramesh · 1 photo · Tender". */
export function harvestLine(h: HarvestView): string {
  const grade = gradeLabel(h.quality);
  return [grade && `Grade: ${grade}`, `By ${h.enteredByLabel}`, h.photos.length ? `${h.photos.length} photo` : null, h.notes]
    .filter(Boolean)
    .join(' · ');
}

/** One harvest in the sheet: day, grade, who, photos, note; Delete (asks first) for people who may fix entries. */
function HarvestDetails({ harvest: h, onDelete }: { harvest: HarvestView; onDelete?: () => Promise<string | null> }) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const grade = gradeLabel(h.quality);

  async function remove() {
    setError(await (onDelete as () => Promise<string | null>)());
    setConfirming(false);
  }

  return (
    <View style={rs.editor}>
      <Text style={styles.detail}>{formatDate(h.harvestDate)}</Text>
      {grade ? <Text style={styles.detail}>Grade: {grade}</Text> : null}
      <Text style={styles.muted}>By {h.enteredByLabel}</Text>
      <Thumbs urls={h.photos.map((p) => p.url)} />
      {h.notes ? <Text style={styles.detail}>{h.notes}</Text> : null}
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
        <Tap accessibilityRole="button" accessibilityLabel={`Delete ${h.crop.name} ${formatDate(h.harvestDate)}`} onPress={() => setConfirming(true)} style={styles.link}>
          <Text style={styles.danger}>Delete</Text>
        </Tap>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 8 },
  count: { fontSize: 13, color: colors.muted, fontWeight: '400' },
  detail: { fontSize: 15, color: colors.text },
  muted: { fontSize: 13, color: colors.muted },
  confirm: { flexDirection: 'row', gap: 16 },
  link: { minHeight: TOUCH, justifyContent: 'center', alignSelf: 'flex-start' },
  linkText: { fontSize: 14, fontWeight: '700', color: colors.primary },
  danger: { fontSize: 14, fontWeight: '700', color: colors.errorText },
});
