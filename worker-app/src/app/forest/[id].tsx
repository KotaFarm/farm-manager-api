import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { Muted, OfflineLine, RecordCard, SearchBox, pullToRefresh, recordStyles as rs } from '../../components/records';
import { OwnerScroll } from '../../components/ownerNav';
import { ownerColors as c } from '../../components/theme';
import { Header, Heading, Screen } from '../../components/ui';
import { useOwner } from '../../lib/owner';
import { formatDate } from '../../lib/records/format';
import { canSeeTrees, modeBadge } from '../../lib/records/access';
import { byLayer, growthLine, plantedLine, plantedZones, useZonePlants } from '../../lib/useZonePlants';
import type { ZonePlant } from '../../lib/types';

/**
 * Field → Trees → a planted forest (e.g. the Miyawaki forest): every species
 * planted in that zone, tallest layer first, each with its Hindi and English
 * name and, when tapped, plain facts (height, growth, uses). Read only.
 */
export default function ForestScreen() {
  const router = useRouter();
  const owner = useOwner();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { plants, offline, refresh } = useZonePlants();
  const [find, setFind] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);

  const here = useMemo(() => (plants ?? []).filter((p) => p.zoneId === id), [plants, id]);
  const groups = useMemo(() => {
    const q = find.trim().toLowerCase();
    const shown = here.filter((p) => !q || [p.name, p.localName, p.englishName, p.scientificName, p.uses].join(' ').toLowerCase().includes(q));
    return byLayer(shown);
  }, [here, find]);

  if (!owner.ready) return null;
  if (!owner.farm) return <Redirect href="/" />;
  if (!canSeeTrees(owner.farm)) return <Redirect href="/owner" />;
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/trees'));
  const zone = plantedZones(here)[0];

  return (
    <Screen mode="owner" tab="field">
      <Header badge={modeBadge(owner.farm.role)} title={zone?.name ?? 'Planted forest'} subtitle={zone ? plantedLine(zone) : undefined} onBack={leave} />
      <OwnerScroll testID="forest-scroll" contentContainerStyle={rs.body} keyboardShouldPersistTaps="handled" refreshControl={pullToRefresh(() => void refresh())}>
        {offline ? <OfflineLine saved={!!plants} onPress={() => void refresh()} /> : null}
        {!zone ? (
          <Muted>{plants ? 'Nothing is listed as planted here.' : 'Loading…'}</Muted>
        ) : (
          <>
            <View style={rs.summary}>
              {zone.description ? <Text style={styles.about}>{zone.description}</Text> : null}
              <Text style={rs.summaryMeta}>
                {[plantedLine(zone), zone.plantedOn ? `planted ${formatDate(zone.plantedOn)}` : null].filter(Boolean).join(' · ')}
              </Text>
              <Text style={rs.summaryMeta}>Tap a plant to see how tall it grows and what it is good for.</Text>
            </View>
            <SearchBox value={find} onChangeText={setFind} placeholder="Find a plant (Hindi, English or use)" />
            {groups.length ? null : <Muted>No plant matches.</Muted>}
            {groups.map((g) => (
              <View key={g.key} style={styles.group}>
                <Heading en={`${g.label} (${g.plants.length})`} />
                {g.plants.map((p) => (
                  <PlantCard key={p.id} plant={p} open={openId === p.id} onPress={() => setOpenId(openId === p.id ? null : p.id)} />
                ))}
              </View>
            ))}
          </>
        )}
      </OwnerScroll>
    </Screen>
  );
}

/** "कुमट · Kumatth" on top, the English and scientific name under it; open: the facts. */
function PlantCard(props: { plant: ZonePlant; open: boolean; onPress: () => void }) {
  const p = props.plant;
  const title = [p.localName, p.name].filter(Boolean).join(' · ');
  const sub = [p.englishName, p.scientificName].filter(Boolean).join(' · ') || 'Not identified yet';
  const growth = growthLine(p);
  return (
    <RecordCard title={title} subtitle={sub} value={p.count ? String(p.count) : null} open={props.open} onPress={props.onPress} accessibilityLabel={`${p.name}, ${p.count ?? 0} planted`}>
      {props.open ? (
        <View style={styles.facts}>
          {p.about ? <Text style={styles.about}>{p.about}</Text> : null}
          {growth ? <Fact label="Growth" value={growth} /> : null}
          {p.uses ? <Fact label="Good for" value={p.uses} /> : null}
          {p.count ? <Fact label="Planted" value={[`${p.count}`, p.plantedOn ? formatDate(p.plantedOn) : null, p.source].filter(Boolean).join(' · ')} /> : null}
        </View>
      ) : null}
    </RecordCard>
  );
}

function Fact(props: { label: string; value: string }) {
  return (
    <Text style={styles.fact}>
      <Text style={styles.factLabel}>{props.label}: </Text>
      {props.value}
    </Text>
  );
}

const styles = StyleSheet.create({
  group: { gap: 8 },
  facts: { gap: 6, paddingHorizontal: 14, paddingBottom: 12 },
  about: { fontSize: 15, color: c.text },
  fact: { fontSize: 14, color: c.text },
  factLabel: { fontWeight: '700', color: c.muted },
});
