import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView } from 'react-native';
import { pullToRefresh, Badge, Chips, EditSheet, Muted, RecordCard, SearchBox, SyncBar, recordStyles as rs, useSavedNotice } from '../components/records';
import { TreeEditor } from '../components/TreeEditors';
import { AddFab, SectionTabs, SyncDot } from '../components/ownerNav';
import { Header, Screen } from '../components/ui';
import { fieldSections } from '../lib/ownerNav';
import { useOwner } from '../lib/owner';
import { agoLabel } from '../lib/records/format';
import { checkDue } from '../lib/records/summary';
import { compact, nextTag } from '../lib/records/forms';
import { HEALTH, HEALTH_TONE, label } from '../lib/records/labels';
import { canSeeTrees, modeBadge } from '../lib/records/access';
import { useRecords } from '../lib/records/useRecords';
export { CHECK_DUE_DAYS, checkDue } from '../lib/records/summary';

type Filter = 'ALL' | 'HEALTHY' | 'UNHEALTHY' | 'DEAD' | 'DUE';

/** Owner screen: every tagged tree with its health; tap one for its checks. */
export default function TreesScreen() {
  const router = useRouter();
  const owner = useOwner();
  const r = useRecords();
  // From the Today tab's "+ Add": open the tag-a-tree form at once.
  const { add } = useLocalSearchParams<{ add?: string }>();
  const [filter, setFilter] = useState<Filter>('ALL');
  const [find, setFind] = useState('');
  const [adding, setAdding] = useState(!!add && r.can.trees);
  const { notify, notice } = useSavedNotice();

  const { trees, crops, zones } = r.data;
  const counts = useMemo(() => {
    const n = { HEALTHY: 0, UNHEALTHY: 0, DEAD: 0, DUE: 0 };
    for (const t of trees) {
      if (t.health) n[t.health] += 1;
      if (checkDue(t)) n.DUE += 1;
    }
    return n;
  }, [trees]);
  const shown = useMemo(() => {
    const q = find.trim().toLowerCase();
    return trees.filter(
      (t) =>
        (filter === 'ALL' || (filter === 'DUE' ? checkDue(t) : t.health === filter)) &&
        (!q || `${t.tag} ${t.crop.name} ${t.crop.localName ?? ''} ${t.zone?.name ?? ''}`.toLowerCase().includes(q)),
    );
  }, [trees, filter, find]);

  // Wait for the saved sign-in before deciding (a reload lands here directly).
  if (!owner.ready) return null;
  if (!owner.farm) return <Redirect href="/" />;
  if (!canSeeTrees(owner.farm)) return <Redirect href="/owner" />;

  return (
    <Screen mode="owner" tab="field" fab={r.can.trees && !adding ? <AddFab label="Tree" onPress={() => setAdding(true)} testID="new-tree" /> : null}>
      <Header badge={modeBadge(owner.farm.role)} title="Trees" subtitle={`${trees.length} tagged`} right={<SyncDot syncing={r.syncing} waiting={r.waiting} refused={r.ops.filter((o) => o.stuck).length} online={r.online} syncedAt={r.syncedAt} onPress={() => void r.refresh()} />} />
      <ScrollView testID="records-scroll" contentContainerStyle={rs.body} keyboardShouldPersistTaps="handled" refreshControl={pullToRefresh(() => void r.refresh())}>
        <SectionTabs sections={fieldSections(owner.farm)} current="trees" />
        <SyncBar syncing={r.syncing} waiting={r.waiting} refused={r.ops.filter((o) => o.stuck).length} online={r.online} syncedAt={r.syncedAt} onPress={() => void r.refresh()} />
        <Chips
          row
          label="Show"
          options={[
            { value: 'ALL', en: 'All', count: trees.length },
            { value: 'DUE', en: 'Check due', count: counts.DUE },
            ...HEALTH.map((h) => ({ value: h.value, en: h.en, count: counts[h.value] })),
          ]}
          value={filter}
          onChange={(v) => v && setFilter(v as Filter)}
        />
        <SearchBox value={find} onChangeText={setFind} placeholder="Find a tag, species or field" />
        {r.ready && shown.length === 0 ? <Muted>No trees here.</Muted> : null}
        {shown.map((t) => (
          <RecordCard
            key={t.id}
            title={`${t.tag} · ${t.crop.name}`}
            accessibilityLabel={`Tree ${t.tag}`}
            subtitle={[t.zone?.name, t.lastCheckDate ? `checked ${agoLabel(t.lastCheckDate)}` : 'never checked'].filter(Boolean).join(' · ')}
            pending={r.pending.has(t.id)}
            error={r.errors.get(t.id)}
            badge={t.health ? <Badge text={label(HEALTH, t.health) as string} {...HEALTH_TONE[t.health]} /> : null}
            onPress={() => router.push(`/tree/${encodeURIComponent(t.id)}`)}
          />
        ))}
      </ScrollView>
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
