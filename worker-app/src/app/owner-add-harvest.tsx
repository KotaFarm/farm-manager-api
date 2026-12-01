import { Redirect, useRouter } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { HarvestForm, type HarvestDraft } from '../components/HarvestForm';
import { Banner, Button, Header, Screen } from '../components/ui';
import { ownerColors } from '../components/theme';
import { useOwner } from '../lib/owner';
import { useHarvests } from '../lib/useHarvests';

/** Owner / Manager: record a harvest. Sent straight to the server. */
export default function OwnerAddHarvestScreen() {
  const router = useRouter();
  const owner = useOwner();
  const data = useHarvests();

  if (!owner.farm) return <Redirect href="/" />;
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/harvests'));

  async function save(d: HarvestDraft) {
    const error = await data.add(d);
    if (!error) leave();
    return error;
  }

  return (
    <Screen mode="owner">
      <Header badge="Owner mode · मालिक" title="Add Harvest" subtitle={owner.farm.name} onBack={leave} />
      {data.crops ? (
        <HarvestForm crops={data.crops} onSave={save} />
      ) : (
        <View style={styles.loading}>
          {data.error ? (
            <>
              <Banner tone="error">{data.error}</Banner>
              <Button label="Try again" variant="secondary" onPress={data.refresh} />
            </>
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
