import { Redirect, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { ActivityIndicator } from 'react-native-paper';
import { HarvestForm, type HarvestDraft } from '../components/HarvestForm';
import { Banner, Button, Header, Screen } from '../components/ui';
import { OfflineLine } from '../components/records';
import { ownerColors } from '../components/theme';
import { useOwner } from '../lib/owner';
import { modeBadge } from '../lib/records/access';
import { useHarvests } from '../lib/useHarvests';
import { useHarvestPhotoReader } from '../lib/useHarvestPhotoReader';

/** Owner / Manager: record a harvest. Sent straight to the server. */
export default function OwnerAddHarvestScreen() {
  const router = useRouter();
  const owner = useOwner();
  const data = useHarvests();
  // The farm's form help (null = off); the form's switch decides whether a photo is read.
  const readPhoto = useHarvestPhotoReader();
  // The farm's recent harvests (saved on the phone) rank the "Recent" crops.
  const history = useMemo(() => (data.recent ?? []).map((h) => ({ cropId: h.crop.id, date: h.harvestDate, kg: h.weightKg })), [data.recent]);

  // Wait for the saved sign-in before deciding (a reload lands here directly).

  if (!owner.ready) return null;

  if (!owner.farm) return <Redirect href="/" />;
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/harvests'));

  async function save(d: HarvestDraft) {
    const error = await data.add(d);
    if (!error) leave();
    return error;
  }

  return (
    <Screen mode="owner">
      <Header badge={modeBadge(owner.farm.role)} title="Add harvest" onBack={leave} />
      {data.crops ? (
        <HarvestForm crops={data.crops} onSave={save} scope={`farm.${owner.farm.id}`} history={history} readPhoto={readPhoto} />
      ) : (
        <View style={styles.loading}>
          {data.error ? (
            <>
              <Banner tone="error">{data.error}</Banner>
              <Button label="Try again" variant="secondary" onPress={data.refresh} />
            </>
          ) : data.offline ? (
            // First visit with no signal: say so (and retry), not an endless spinner.
            <OfflineLine saved={false} onPress={() => void data.refresh()} />
          ) : (
            <ActivityIndicator color={ownerColors.primary} />
          )}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, padding: 16, gap: 12, justifyContent: 'center' },
});
