import { Redirect, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView } from 'react-native';
import { pullToRefresh, AddButton, Badge, Chips, Muted, RecordCard, SearchBox, SyncBar, recordStyles as rs } from '../components/records';
import { TreeEditor } from '../components/TreeEditors';
import { Header, Screen } from '../components/ui';
import { useOwner } from '../lib/owner';
import { agoLabel, daysSince } from '../lib/records/format';
import { compact, nextTag } from '../lib/records/forms';
import { HEALTH, HEALTH_TONE, label } from '../lib/records/labels';
import { canSeeTrees, modeBadge } from '../lib/records/access';
import { useRecords } from '../lib/records/useRecords';
import type { TreeView } from '../lib/types';

/** Trees not looked at for this many days show under "Check due". */
export const CHECK_DUE_DAYS = 30;

type Filter = 'ALL' | 'HEALTHY' | 'UNHEALTHY' | 'DEAD' | 'DUE';

export function checkDue(t: TreeView, now: Date = new Date()): boolean {
  return t.health !== 'DEAD' && (!t.lastCheckDate || daysSince(t.lastCheckDate, now) >= CHECK_DUE_DAYS);
}

/** Owner screen: every tagged tree with its health; tap one for its checks. */
export default function TreesScreen() {
  const router = useRouter();
  const owner = useOwner();
  const r = useRecords();
  const [filter, setFilter] = useState<Filter>('ALL');
  const [find, setFind] = useState('');
  const [adding, setAdding] = useState(false);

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
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/owner'));

  return (
    <Screen mode="owner">
      <Header badge={modeBadge(owner.farm.role)} title="Trees · पेड़" subtitle={`${owner.farm.name} · ${trees.length} tagged`} onBack={leave} />
      <ScrollView testID="records-scroll" contentContainerStyle={rs.body} keyboardShouldPersistTaps="handled" refreshControl={pullToRefresh(() => void r.refresh())}>
        <SyncBar syncing={r.syncing} waiting={r.waiting} refused={r.ops.filter((o) => o.stuck).length} online={r.online} syncedAt={r.syncedAt} onPress={() => void r.refresh()} />
        {r.can.trees ? (
          adding ? (
            <RecordCard title="Tag a tree · पेड़ टैग करें" open>
              <TreeEditor
                trees={trees}
                crops={crops}
                zones={zones}
                suggestedTag={nextTag(trees)}
                onSave={(body) => {
                  void r.change({ type: 'create', kind: 'tree', clientId: r.newClientId(), body: compact(body) });
                  setAdding(false);
                }}
                onCancel={() => setAdding(false)}
              />
            </RecordCard>
          ) : (
            <AddButton label="Tag a tree · पेड़ टैग करें" onPress={() => setAdding(true)} testID="new-tree" />
          )
        ) : null}
        <Chips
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
    </Screen>
  );
}
