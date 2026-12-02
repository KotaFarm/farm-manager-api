import { biParts } from '../lib/lang';
import { Redirect, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { ActivityIndicator } from 'react-native-paper';
import { HarvestForm, type HarvestDraft } from '../components/HarvestForm';
import { Banner, Button, Header, Screen } from '../components/ui';
import { colors } from '../components/theme';
import { newClientId } from '../lib/device';
import { buildHarvestPayload, formatKg } from '../lib/harvest';
import { enqueue } from '../lib/outbox';
import { useSession } from '../lib/session';
import { useCatalog } from '../lib/useCatalog';

/** Worker: record a harvest. Saves on the phone first; sends when online. */
export default function AddHarvestScreen() {
  const router = useRouter();
  const { session } = useSession();
  const { catalog, error, refresh } = useCatalog(session?.token);

  if (!session) return <Redirect href="/login" />;
  const workerId = session.worker.id;
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/home'));

  async function save(d: HarvestDraft) {
    const crop = catalog?.crops.find((c) => c.id === d.cropId)?.name;
    await enqueue({
      kind: 'harvest',
      label: `${crop} · ${formatKg(d.kg)}`,
      payload: buildHarvestPayload({ clientId: newClientId(), date: d.date, cropId: d.cropId, kg: d.kg, grade: d.grade, note: d.note }),
      photos: d.photos,
      queuedAt: new Date().toISOString(),
      by: workerId,
    });
    leave();
    return null;
  }

  return (
    <Screen>
      <Header title={biParts('Add Harvest', 'फसल तुड़ाई जोड़ें').main} subtitle={biParts('Add Harvest', 'फसल तुड़ाई जोड़ें').second} onBack={leave} />
      {catalog ? (
        <HarvestForm crops={catalog.crops} onSave={save} scope={`worker.${workerId}`} />
      ) : (
        <View style={styles.loading}>
          {error ? (
            <>
              <Banner tone="error">{error}</Banner>
              <Button label="Try again" variant="secondary" onPress={refresh} />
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
