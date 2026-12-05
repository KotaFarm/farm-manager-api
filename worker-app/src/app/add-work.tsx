import { bi, biParts } from '../lib/lang';
import { Redirect, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { ActivityIndicator } from 'react-native-paper';
import { WorkForm, type WorkDraft } from '../components/WorkForm';
import { Banner, Button, Header, Screen } from '../components/ui';
import { colors } from '../components/theme';
import { buildPayload, todayISO, type LastWork } from '../lib/draft';
import { currentLocation, newClientId } from '../lib/device';
import { markJustSaved } from '../lib/justSaved';
import { enqueue } from '../lib/outbox';
import { PREVIEW_ONLY, previewing } from '../lib/preview';
import { formatDate } from '../lib/records/format';
import { useSession } from '../lib/session';
import { KEYS } from '../lib/storage';
import { useCatalog } from '../lib/useCatalog';
import { useSaved } from '../lib/useSaved';

/** Worker: record today's work on one screen. Saved on the phone first; sent when online. */
export default function AddWorkScreen() {
  const router = useRouter();
  const { ready, session } = useSession();
  const { catalog, error: catalogError, refresh } = useCatalog(session?.token);
  const me = session ? `${session.farm.id}.${session.worker.id}` : null;
  const [last, setLast] = useSaved<LastWork | null>(me && `${KEYS.reads}.lastWork.${me}`, null);

  // Wait for the saved login: a reload (web, or Restart after an update) lands here directly.
  if (!ready) return null;
  if (!session) return <Redirect href="/login" />;
  const workerId = session.worker.id;

  const leave = () => (router.canGoBack() ? router.back() : router.replace('/home'));
  const name = biParts('Add Work', 'काम जोड़ें');
  const title = name.main;
  const subtitle = name.second ? `${name.second} · ${formatDate(todayISO())}` : formatDate(todayISO());

  async function save(d: WorkDraft) {
    if (previewing()) return PREVIEW_ONLY;
    const location = await currentLocation();
    const date = todayISO();
    const clientId = newClientId();
    await enqueue({
      payload: buildPayload({ clientId, date, lines: d.lines, note: d.note, location }),
      photos: d.photos,
      queuedAt: new Date().toISOString(),
      by: workerId,
      ...(d.label ? { label: d.label } : {}),
    });
    if (d.lines.length) setLast({ date, lines: d.lines });
    markJustSaved({ clientId, label: d.label ?? 'Note' });
    leave();
    return null;
  }

  return (
    <Screen>
      {catalog ? (
        <WorkForm catalog={catalog} last={last} title={title} subtitle={subtitle} onLeave={leave} onSave={save} />
      ) : (
        <>
          <Header title={title} subtitle={subtitle} onBack={leave} />
          <View style={styles.loading}>
            {catalogError ? (
              <>
                <Banner tone="error">{catalogError}</Banner>
                <Button label={bi('Try again', 'फिर से कोशिश करें')} variant="secondary" onPress={refresh} />
              </>
            ) : (
              <ActivityIndicator color={colors.primary} />
            )}
          </View>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, padding: 16, gap: 12, justifyContent: 'center' },
});
