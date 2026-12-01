import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Banner, Button, Header, Heading, Screen } from '../components/ui';
import { TOUCH, colors, radius } from '../components/theme';
import { api } from '../lib/api';
import { totalLabourHours } from '../lib/draft';
import { discard, listPending, syncOutbox, type PendingEntry } from '../lib/outbox';
import { useSession } from '../lib/session';
import type { ActivityView } from '../lib/types';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Today: add work, see what's waiting to send, see recent entries. */
export default function HomeScreen() {
  const router = useRouter();
  const { session, setSession } = useSession();
  const [recent, setRecent] = useState<ActivityView[]>([]);
  const [pending, setPending] = useState<PendingEntry[]>([]);
  const [status, setStatus] = useState<{ tone: 'info' | 'warn'; text: string } | null>(null);
  const [syncing, setSyncing] = useState(false);

  const refresh = useCallback(async () => {
    if (!session) return;
    setSyncing(true);
    const result = await syncOutbox(session.token);
    setPending(await listPending());
    if (result.needsLogin) {
      await setSession(null);
      router.replace('/login');
      return;
    }
    if (result.sent > 0) {
      setStatus({ tone: 'info', text: `${plural(result.sent, 'entry', 'entries')} sent · भेज दिया` });
    } else if (result.remaining > 0) {
      setStatus({
        tone: 'warn',
        text: `${plural(result.remaining, 'entry', 'entries')} saved on this phone, waiting to send (${result.error})`,
      });
    } else {
      setStatus(null);
    }
    try {
      setRecent(await api.recentActivities(session.token));
    } catch {
      // Offline: keep showing what we had.
    }
    setSyncing(false);
  }, [session, setSession, router]);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  if (!session) return <Redirect href="/login" />;

  async function remove(clientId: string) {
    await discard(clientId);
    setPending(await listPending());
  }

  async function switchWorker() {
    await setSession(null);
    router.replace('/login');
  }

  return (
    <Screen>
      <Header
        title={`Namaste, ${session.worker.name}`}
        subtitle={session.farm.name}
        right={
          <Pressable accessibilityRole="button" onPress={switchWorker} style={styles.switch}>
            <Text style={styles.switchText}>Switch</Text>
          </Pressable>
        }
      />
      <ScrollView contentContainerStyle={styles.body}>
        <Button label="Add work · काम जोड़ें" icon="plus" onPress={() => router.push('/add-work')} testID="add-work" />

        {status ? <Banner tone={status.tone}>{status.text}</Banner> : null}

        {pending.length > 0 ? (
          <View style={styles.section}>
            <Heading en="Waiting to send" hi="भेजना बाकी" />
            {pending.map((p) => (
              <View key={p.payload.clientId} style={[styles.card, styles.cardPending]}>
                <Text style={styles.cardTitle}>
                  {p.payload.activityDate} · {plural(p.payload.lines.length, 'line', 'lines')} ·{' '}
                  {totalLabourHours(p.payload.lines)} h
                </Text>
                {p.payload.description ? <Text style={styles.cardText}>{p.payload.description}</Text> : null}
                {p.stuck ? (
                  <>
                    <Text style={styles.cardError}>Not accepted: {p.lastError}</Text>
                    <Pressable accessibilityRole="button" onPress={() => remove(p.payload.clientId)}>
                      <Text style={styles.removeText}>Remove</Text>
                    </Pressable>
                  </>
                ) : null}
              </View>
            ))}
            <Button label="Send now" variant="secondary" icon="sync" onPress={refresh} busy={syncing} />
          </View>
        ) : null}

        <View style={styles.section}>
          <Heading en="Recent work" hi="हाल का काम" />
          {recent.length === 0 ? <Text style={styles.empty}>Nothing yet. Tap “Add work”.</Text> : null}
          {recent.map((a) => (
            <View key={a.id} style={styles.card}>
              <View style={styles.cardTop}>
                <Text style={styles.cardTitle}>{a.activityDate.slice(0, 10)}</Text>
                <Text style={styles.cardHours}>{a.labourHours} h</Text>
              </View>
              {a.lines.map((l) => (
                <Text key={l.id} style={styles.cardText}>
                  {l.activityType.name}
                  {l.zone ? ` · ${l.zone.name}` : ''} · {l.workerCount} × {l.hoursEach} h
                </Text>
              ))}
              {a.description ? <Text style={styles.cardNote}>{a.description}</Text> : null}
              {a.photos.length > 0 ? (
                <View style={styles.thumbs}>
                  {a.photos.map((p) => (
                    <Image key={p.url} source={{ uri: p.url }} style={styles.thumb} accessibilityLabel="Work photo" />
                  ))}
                </View>
              ) : null}
            </View>
          ))}
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 18 },
  section: { gap: 10 },
  switch: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderRadius: radius.pill, backgroundColor: colors.primaryDark },
  switchText: { color: colors.onPrimary, fontWeight: '600' },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 4 },
  cardPending: { borderColor: '#E8C98F', backgroundColor: '#FFFBF3' },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between' },
  cardTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  cardHours: { fontSize: 15, fontWeight: '700', color: colors.primary },
  cardText: { fontSize: 14, color: colors.text },
  cardNote: { fontSize: 13, color: colors.muted },
  cardError: { fontSize: 13, color: colors.errorText },
  removeText: { fontSize: 14, fontWeight: '700', color: colors.errorText, minHeight: TOUCH, textAlignVertical: 'center', lineHeight: TOUCH },
  empty: { color: colors.muted, fontSize: 14 },
  thumbs: { flexDirection: 'row', gap: 8, marginTop: 4 },
  thumb: { width: 56, height: 56, borderRadius: radius.sm, backgroundColor: colors.ground },
});
