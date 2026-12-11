import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import { AddButton, pullToRefresh, EditSheet, Muted, RecordCard, SearchBox, Segmented, SyncBar, recordStyles as rs, useSavedNotice } from '../components/records';
import { TreeDashboard, TreeGroupCard, type TreeFilter } from '../components/TreeDashboard';
import { TreeEditor } from '../components/TreeEditors';
import { ownerColors as c } from '../components/theme';
import { AddMenu, SectionTabs, SyncDot, OwnerScroll } from '../components/ownerNav';
import { Header, Screen } from '../components/ui';
import { fieldSections } from '../lib/ownerNav';
import { useOwner } from '../lib/owner';
import { agoLabel, formatDate } from '../lib/records/format';
import { checkDue, groupTrees, growthPhotos, treeStats, type TreeGrouping } from '../lib/records/summary';
import { compact, nextTag } from '../lib/records/forms';
import { canSeeTrees, modeBadge } from '../lib/records/access';
import { useRecords } from '../lib/records/useRecords';
import { plantedLine, plantedZones, useZonePlants } from '../lib/useZonePlants';
import type { TreeView } from '../lib/types';
export { CHECK_DUE_DAYS, checkDue } from '../lib/records/summary';

/** Trees in one group are listed when it's opened; a search or filter opens every group. */
const GROUP_BY = [
  { value: 'crop', en: 'By crop' },
  { value: 'field', en: 'By field' },
];

const FILTER_LABEL: Record<Exclude<TreeFilter, 'ALL'>, string> = { DUE: 'check due', UNHEALTHY: 'unhealthy', DEAD: 'dead' };

/**
 * Owner Field → Trees: planted forests first (one card each, opens what was
 * planted there), a dashboard (due, unhealthy, dead, growth photos), then
 * trees by crop or field; tap one to check it.
 */
export default function TreesScreen() {
  const router = useRouter();
  const owner = useOwner();
  const r = useRecords();
  // Planted forests (e.g. the Miyawaki forest): what was planted, by species.
  const { plants, refresh: refreshPlants } = useZonePlants();
  const forests = useMemo(() => plantedZones(plants ?? []), [plants]);
  // "+ Add" → Tree check opens with ?due=1 (trees due for a check); More → Tag a new tree with ?add=1.
  const { add, due } = useLocalSearchParams<{ add?: string; due?: string }>();
  const [filter, setFilter] = useState<TreeFilter>(due ? 'DUE' : 'ALL');
  const [by, setBy] = useState<TreeGrouping>('crop');
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const [find, setFind] = useState('');
  const [adding, setAdding] = useState(!!add && r.can.trees);
  // A reload or link lands here before the saved sign-in is read: open the form once the role allows it.
  const [addSeen, setAddSeen] = useState(!!add && r.can.trees);
  if (add && r.can.trees && !addSeen) {
    setAddSeen(true);
    setAdding(true);
  }
  const { notify, notice } = useSavedNotice();

  const { trees, crops, zones, checks } = r.data;
  const stats = useMemo(() => treeStats(trees), [trees]);
  const photos = useMemo(() => growthPhotos(checks, trees), [checks, trees]);
  const groups = useMemo(() => {
    const q = find.trim().toLowerCase();
    const shown = trees.filter(
      (t) =>
        (filter === 'ALL' || (filter === 'DUE' ? checkDue(t) : t.health === filter)) &&
        (!q || `${t.tag} ${t.crop.name} ${t.crop.localName ?? ''} ${t.zone?.name ?? ''}`.toLowerCase().includes(q)),
    );
    return groupTrees(shown, by);
  }, [trees, filter, find, by]);
  // Narrowed down (filter, search or a single group): show every tree at once.
  const allOpen = filter !== 'ALL' || !!find.trim() || groups.length === 1;
  const openTree = (id: string) => router.push(`/tree/${encodeURIComponent(id)}`);
  const toggle = (key: string) =>
    setOpened((o) => {
      const next = new Set(o);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const line = (t: TreeView) =>
    [by === 'crop' ? t.zone?.name : t.crop.name, t.lastCheckDate ? `checked ${agoLabel(t.lastCheckDate)}` : 'never checked'].filter(Boolean).join(' · ');

  // Wait for the saved sign-in before deciding (a reload lands here directly).
  if (!owner.ready) return null;
  if (!owner.farm) return <Redirect href="/" />;
  if (!canSeeTrees(owner.farm)) return <Redirect href="/owner" />;

  return (
    <Screen mode="owner" tab="field" fab={adding ? null : <AddMenu here={{ 'tag-tree': () => setAdding(true) }} />}>
      <Header badge={modeBadge(owner.farm.role)} title="Trees" subtitle={`${trees.length} tagged`} right={<SyncDot syncing={r.syncing} waiting={r.waiting} refused={r.ops.filter((o) => o.stuck).length} online={r.online} syncedAt={r.syncedAt} onPress={() => void r.refresh()} />} />
      <OwnerScroll testID="records-scroll" contentContainerStyle={rs.body} keyboardShouldPersistTaps="handled" refreshControl={pullToRefresh(() => {
          void r.refresh();
          void refreshPlants();
        })}>
        <SectionTabs sections={fieldSections(owner.farm)} current="trees" />
        <SyncBar syncing={r.syncing} waiting={r.waiting} refused={r.ops.filter((o) => o.stuck).length} online={r.online} syncedAt={r.syncedAt} onPress={() => void r.refresh()} />
        {forests.map((f) => (
          <RecordCard
            key={f.id}
            testID={`forest-${f.id}`}
            title={f.name}
            subtitle={[plantedLine(f), f.plantedOn ? `planted ${formatDate(f.plantedOn)}` : null].filter(Boolean).join(' · ')}
            value="›"
            accessibilityLabel={`${f.name}: what was planted`}
            onPress={() => router.push(`/forest/${encodeURIComponent(f.id)}`)}
          />
        ))}
        {trees.length ? <TreeDashboard stats={stats} photos={photos} filter={filter} onFilter={setFilter} onOpenTree={openTree} /> : null}
        {trees.length ? (
          <>
            <Segmented options={GROUP_BY} value={by} onChange={(v) => setBy(v as TreeGrouping)} />
            <SearchBox value={find} onChangeText={setFind} placeholder="Find a tag, species or field" />
          </>
        ) : null}
        {filter !== 'ALL' ? (
          <View style={styles.showing}>
            <Text style={styles.showingText}>Showing {FILTER_LABEL[filter]} only</Text>
            <Button compact onPress={() => setFilter('ALL')}>
              Show all
            </Button>
          </View>
        ) : null}
        {/* No trees at all: say what comes first instead of an empty search. */}
        {r.ready && trees.length === 0 ? (
          <>
            <Muted>{r.can.trees ? 'No trees tagged yet. Give each tree a tag, then check it from here.' : 'No trees tagged yet.'}</Muted>
            {r.can.trees ? <AddButton label="Tag a new tree" onPress={() => setAdding(true)} /> : null}
          </>
        ) : null}
        {r.ready && trees.length > 0 && groups.length === 0 ? <Muted>No trees here.</Muted> : null}
        {groups.map((g) => (
          <TreeGroupCard
            key={g.key}
            group={g}
            open={allOpen || opened.has(g.key)}
            onToggle={() => toggle(g.key)}
            line={line}
            pending={r.pending}
            errors={r.errors}
            onOpenTree={openTree}
          />
        ))}
      </OwnerScroll>
      <EditSheet visible={adding} title="Tag a tree" onClose={() => setAdding(false)}>
        <TreeEditor
          trees={trees}
          crops={crops}
          zones={zones}
          suggestedTag={nextTag(trees)}
          onSave={(body) => {
            void r.change({ type: 'create', kind: 'tree', clientId: r.newClientId(), body: compact(body) });
            setAdding(false);
            notify('Tree tagged');
          }}
          onCancel={() => setAdding(false)}
        />
      </EditSheet>
      {notice}
    </Screen>
  );
}

const styles = StyleSheet.create({
  showing: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  showingText: { fontSize: 14, fontWeight: '600', color: c.muted },
});
