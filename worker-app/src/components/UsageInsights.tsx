import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { ownerColors as colors, radius } from './theme';
import { Banner, Heading } from './ui';
import { sinceLabel } from '../lib/records/format';
import { formUse, screenLabel } from '../lib/usage';
import type { UsageSummary } from '../lib/types';

const TOP_SCREENS = 8;

function minutes(m: number): string {
  if (m < 1) return '<1 min';
  if (m < 60) return `${Math.round(m)} min`;
  return `${(m / 60).toFixed(1)} h`;
}

/**
 * People → App use (Owners): who used the app in the period and when last,
 * the screens opened most, and forms opened without saving.
 */
export function UsageInsights(props: { summary: UsageSummary | null; error: string | null; now?: Date }) {
  const { summary } = props;
  const screens = (summary?.events ?? []).filter((e) => e.kind === 'screen').slice(0, TOP_SCREENS);
  const forms = formUse(summary?.events ?? []);
  return (
    <View style={styles.card} testID="app-use">
      <Heading en={`App use · last ${summary?.days ?? 30} days`} />
      {props.error ? <Banner tone="error">{props.error}</Banner> : null}
      {summary && summary.people.length === 0 ? (
        <Text style={styles.muted}>Nothing yet. Use is counted from this version of the app on.</Text>
      ) : null}
      {summary?.people.map((p) => (
        <View key={p.key} style={styles.row}>
          <View style={styles.flex}>
            <Text style={styles.label}>
              {p.label}
              {p.kind === 'worker' ? <Text style={styles.muted}> · Worker</Text> : null}
            </Text>
            <Text style={styles.muted}>
              {p.activeDays} {p.activeDays === 1 ? 'day' : 'days'} · {minutes(p.minutes)} · {p.actions} saved or changed
            </Text>
          </View>
          <Text style={styles.value}>{sinceLabel(p.lastAt, props.now)}</Text>
        </View>
      ))}
      {screens.length ? (
        <>
          <Text style={styles.sub}>Most opened screens</Text>
          {screens.map((s) => (
            <View key={s.name} style={styles.row}>
              <Text style={[styles.flex, styles.text]}>{screenLabel(s.name)}</Text>
              <Text style={styles.value}>
                {s.count}× · {s.people} {s.people === 1 ? 'person' : 'people'}
              </Text>
            </View>
          ))}
        </>
      ) : null}
      {forms.length ? (
        <>
          <Text style={styles.sub}>Forms: opened → saved</Text>
          {forms.map((f) => (
            <View key={f.screen} style={styles.row}>
              <Text style={[styles.flex, styles.text]}>{screenLabel(f.screen)}</Text>
              <Text style={[styles.value, f.saved < f.opened / 2 && styles.warn]}>
                {f.opened} → {f.saved}
              </Text>
            </View>
          ))}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    gap: 10,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  flex: { flex: 1 },
  label: { fontSize: 16, fontWeight: '600', color: colors.text },
  text: { fontSize: 15, color: colors.text },
  value: { fontSize: 15, fontWeight: '600', color: colors.text },
  warn: { color: colors.errorText },
  sub: { fontSize: 14, fontWeight: '700', color: colors.muted, marginTop: 6 },
  muted: { fontSize: 14, color: colors.muted },
});
