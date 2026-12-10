import { bi, biParts } from '../lib/lang';
import { Redirect, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { ActivityIndicator } from 'react-native-paper';
import { HarvestForm, type HarvestDraft } from '../components/HarvestForm';
import { Banner, Button, Header, Screen } from '../components/ui';
import { SCREEN_HELP } from '../lib/speak';
import { colors } from '../components/theme';
import { newClientId } from '../lib/device';
import { buildHarvestPayload, formatKg } from '../lib/harvest';
import { markJustSaved } from '../lib/justSaved';
import { enqueue } from '../lib/outbox';
import { PREVIEW_ONLY, previewing } from '../lib/preview';
import { KEYS } from '../lib/storage';
import { useSaved } from '../lib/useSaved';
import type { FarmHarvestView, HarvestView } from '../lib/types';
import { useMemo } from 'react';
import { useSession } from '../lib/session';
import { useCatalog } from '../lib/useCatalog';

/** Worker: record a harvest. Saves on the phone first; sends when online. */
export default function AddHarvestScreen() {
  const router = useRouter();
  const { ready, session } = useSession();
  const { catalog, error, refresh } = useCatalog(session?.token);
  // This worker's recent harvests (saved by the home screen) give each crop its usual kg.
  const me = session ? `${session.farm.id}.${session.worker.id}` : null;
  const [mine] = useSaved<HarvestView[]>(me && `${KEYS.reads}.myHarvests.${me}`, []);
  const history = useMemo(() => mine.map((h) => ({ cropId: h.crop.id, date: h.harvestDate, kg: h.weightKg })), [mine]);
  // Everyone else's recent harvests (also saved by the home screen), only for the duplicate warning.
  const [farm] = useSaved<FarmHarvestView[]>(me && `${KEYS.reads}.farmHarvests.${me}`, []);
  const others = useMemo(() => farm.filter((h) => !h.mine).map((h) => ({ cropId: h.crop.id, date: h.harvestDate, kg: h.weightKg, by: h.enteredByLabel })), [farm]);

  // Wait for the saved login: a reload (web, or Restart after an update) lands here directly.
  if (!ready) return null;
  if (!session) return <Redirect href="/login" />;
  const workerId = session.worker.id;
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/home'));

  async function save(d: HarvestDraft) {
    if (previewing()) return PREVIEW_ONLY;
    const crop = catalog?.crops.find((c) => c.id === d.cropId)?.name;
    const clientId = newClientId();
    const label = `${crop} · ${formatKg(d.kg)}`;
    await enqueue({
      kind: 'harvest',
      label,
      payload: buildHarvestPayload({ clientId, date: d.date, cropId: d.cropId, kg: d.kg, grade: d.grade, note: d.note }),
      photos: d.photos,
      queuedAt: new Date().toISOString(),
      by: workerId,
    });
    markJustSaved({ clientId, label });
    leave();
    return null;
  }

  return (
    <Screen>
      <Header title={biParts('Add Harvest', 'फसल तुड़ाई जोड़ें').main} subtitle={biParts('Add Harvest', 'फसल तुड़ाई जोड़ें').second} onBack={leave} speak={SCREEN_HELP.harvest} />
      {catalog ? (
        <HarvestForm crops={catalog.crops} onSave={save} scope={`worker.${workerId}`} history={history} others={others} />
      ) : (
        <View style={styles.loading}>
          {error ? (
            <>
              <Banner tone="error">{error}</Banner>
              <Button label={bi('Try again', 'फिर से कोशिश करें')} variant="secondary" onPress={refresh} />
            </>
          ) : (
            <ActivityIndicator color={colors.primary} />
          )}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, padding: 16, gap: 12, justifyContent: 'center' },
});
