import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { PhotoStrip } from '../components/Photos';
import { OfflineLine } from '../components/records';
import { Banner, Button, Header, Screen, Tap } from '../components/ui';
import { TOUCH, ownerColors as colors, radius } from '../components/theme';
import { useOwner } from '../lib/owner';
import { modeBadge } from '../lib/records/access';
import { useFarmHealth, weekLabel } from '../lib/useFarmHealth';
import type { FarmHealthGroup } from '../lib/types';

const VERDICT: Record<FarmHealthGroup['verdict'], { label: string; color: string }> = {
  improving: { label: 'Improving', color: colors.primary },
  steady: { label: 'Steady', color: colors.muted },
  attention: { label: 'Needs attention', color: colors.errorText },
  new: { label: 'New this week', color: colors.warnText },
};

/**
 * More → Reports → Farm health: the weekly report Claude writes from the
 * photos workers upload (see ../../AGENTS.md → Farm health). Read only:
 * how each field or crop looks, what to check, and harvest photos whose
 * scale shows a different weight from the one typed in.
 */
export default function FarmHealthScreen() {
  const router = useRouter();
  const owner = useOwner();
  const [week, setWeek] = useState<string | null>(null);
  const data = useFarmHealth(week);

  if (!owner.ready) return null;
  if (!owner.farm) return <Redirect href="/" />;
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/more'));
  const report = data.view?.report ?? null;
  const weeks = data.view?.weeks ?? [];

  return (
    <Screen mode="owner" tab="menu">
      <Header badge={modeBadge(owner.farm.role)} title="Farm health" onBack={leave} />
      <ScrollView contentContainerStyle={styles.body}>
        {data.error ? (
          <>
            <Banner tone="error">{data.error}</Banner>
            <Button label="Try again" icon="refresh" variant="secondary" onPress={data.refresh} />
          </>
        ) : null}
        {data.offline ? <OfflineLine saved={!!data.view} onPress={() => void data.refresh()} /> : null}
        {weeks.length > 1 ? (
          <ScrollView horizontal contentContainerStyle={styles.chips} showsHorizontalScrollIndicator={false}>
            {weeks.map((w) => {
              const on = w === (report?.weekStart ?? week);
              return (
                <Tap key={w} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => setWeek(w)} style={[styles.chip, on && styles.chipOn]}>
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{weekLabel(w)}</Text>
                </Tap>
              );
            })}
          </ScrollView>
        ) : null}
        {!data.view ? (
          data.error || data.offline ? null : <Text style={styles.muted}>Loading…</Text>
        ) : !report ? (
          <View style={styles.card}>
            {data.view.on === false ? (
              <>
                <Text style={styles.title}>Weekly report is off</Text>
                <Text style={styles.text}>Farm health reports are not turned on for this farm, so no report will arrive here.</Text>
              </>
            ) : (
              <>
                <Text style={styles.title}>No report yet</Text>
                <Text style={styles.text}>
                  Each Monday morning a short report on last week arrives here, written from the photos workers upload with their work, harvests and tree checks.
                </Text>
              </>
            )}
          </View>
        ) : (
          <>
            <View style={styles.card}>
              <Text style={styles.title}>Week of {weekLabel(report.weekStart)}</Text>
              <Text style={styles.text} testID="health-overall">{report.overall}</Text>
              <Text style={styles.muted}>From {report.photos} photos</Text>
            </View>
            {report.groups.map((g) => (
              <View key={g.key} style={styles.card}>
                <View style={styles.row}>
                  <Text style={styles.groupName}>{g.label}</Text>
                  <Text style={[styles.verdict, { color: VERDICT[g.verdict].color }]}>{VERDICT[g.verdict].label}</Text>
                </View>
                <Text style={styles.text}>{g.summary}</Text>
                {g.checks.map((c) => (
                  <Text key={c} style={styles.text}>• {c}</Text>
                ))}
                <PhotoStrip uris={g.photos.map((p) => p.url)} label={g.label} />
              </View>
            ))}
            {report.mismatches.length ? (
              <View style={styles.card}>
                <Text style={styles.groupName}>Check these weights</Text>
                {report.mismatches.map((m) => (
                  <Text key={m} style={styles.text}>• {m}</Text>
                ))}
              </View>
            ) : null}
            <Text style={styles.muted}>Written by AI from photos only: it cannot see soil nutrients or pH, and can be wrong.</Text>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 12 },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 8 },
  chips: { flexDirection: 'row', gap: 6 },
  chip: { minHeight: TOUCH, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  chipOn: { borderColor: colors.primary, backgroundColor: colors.primaryTint },
  chipText: { fontSize: 13, fontWeight: '600', color: colors.text },
  chipTextOn: { color: colors.primary },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 18, fontWeight: '800', color: colors.primary },
  groupName: { flex: 1, fontSize: 16, fontWeight: '700', color: colors.text },
  verdict: { fontSize: 13, fontWeight: '700' },
  text: { fontSize: 15, color: colors.text },
  muted: { fontSize: 13, color: colors.muted },
});
