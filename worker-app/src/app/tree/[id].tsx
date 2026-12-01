import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { pullToRefresh, AddButton, AuditText, Badge, Chips, Muted, RecordCard, SyncBar, Thumbs, recordStyles as rs } from '../../components/records';
import { ownerColors as c, radius } from '../../components/theme';
import { CheckEditor, TreeEditor, type CheckDraft } from '../../components/TreeEditors';
import { SyncDot } from '../../components/ownerNav';
import { Header, Heading, Screen } from '../../components/ui';
import { useOwner } from '../../lib/owner';
import { agoLabel, formatDate } from '../../lib/records/format';
import { diff, treeBody, treeForm } from '../../lib/records/forms';
import { HEALTH, HEALTH_TONE, label } from '../../lib/records/labels';
import { localId } from '../../lib/records/ops';
import { canSeeTrees, modeBadge } from '../../lib/records/access';
import { useRecords } from '../../lib/records/useRecords';
import type { TreeHealth } from '../../lib/types';

/** One tree: its details (edit in place), health in one tap, and its checks over time. */
export default function TreeScreen() {
  const router = useRouter();
  const owner = useOwner();
  const r = useRecords();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [mode, setMode] = useState<'view' | 'edit' | 'check'>('view');

  // Wait for the saved sign-in before deciding (a reload lands here directly).
  if (!owner.ready) return null;
  if (!owner.farm) return <Redirect href="/" />;
  if (!canSeeTrees(owner.farm)) return <Redirect href="/owner" />;
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/trees'));
  // A tree added on this phone keeps its page after the server numbers it.
  const tree = r.data.trees.find((t) => t.id === id || (t.clientId && localId(t.clientId) === id));

  if (!tree) {
    return (
      <Screen mode="owner">
        <Header badge={modeBadge(owner.farm.role)} title="Tree" onBack={leave} />
        <View style={rs.body}>
          <Muted>{r.ready ? 'This tree is not on this phone. Pull down on Trees to refresh.' : 'Loading…'}</Muted>
        </View>
      </Screen>
    );
  }

  const checks = r.data.checks.filter((k) => k.treeId === tree.id);

  function setHealth(health: TreeHealth | null) {
    if (tree && health && health !== tree.health) void r.change({ type: 'update', kind: 'tree', id: tree.id, body: { health } });
  }

  function saveCheck(d: CheckDraft) {
    void r.change({
      type: 'create',
      kind: 'check',
      clientId: r.newClientId(),
      parentId: tree?.id,
      body: { checkDate: d.checkDate, ...(d.health ? { health: d.health } : {}), ...(d.notes.trim() ? { notes: d.notes.trim() } : {}) },
      photos: d.photos,
    });
    setMode('view');
  }

  return (
    <Screen mode="owner">
      <Header badge={modeBadge(owner.farm.role)} title={`${tree.tag} · ${tree.crop.name}`} onBack={leave} right={<SyncDot syncing={r.syncing} waiting={r.waiting} refused={r.ops.filter((o) => o.stuck).length} online={r.online} syncedAt={r.syncedAt} onPress={() => void r.refresh()} />} />
      <ScrollView testID="records-scroll" contentContainerStyle={rs.body} keyboardShouldPersistTaps="handled" refreshControl={pullToRefresh(() => void r.refresh())}>
        <SyncBar syncing={r.syncing} waiting={r.waiting} refused={r.ops.filter((o) => o.stuck).length} online={r.online} syncedAt={r.syncedAt} onPress={() => void r.refresh()} />

        <RecordCard
          title={tree.zone?.name ?? 'No field set'}
          subtitle={[tree.taggedDate ? `Tagged ${formatDate(tree.taggedDate)}` : null, tree.lastCheckDate ? `checked ${agoLabel(tree.lastCheckDate)}` : 'never checked'].filter(Boolean).join(' · ')}
          badge={tree.health ? <Badge text={label(HEALTH, tree.health) as string} {...HEALTH_TONE[tree.health]} /> : null}
          pending={r.pending.has(tree.id)}
          error={r.errors.get(tree.id)}
          open={mode === 'edit'}
          accessibilityLabel={r.can.trees ? 'Edit tree' : 'Tree details'}
          onPress={r.can.trees ? () => setMode(mode === 'edit' ? 'view' : 'edit') : undefined}
        >
          {mode === 'edit' ? (
            <TreeEditor
              tree={tree}
              trees={r.data.trees}
              crops={r.data.crops}
              zones={r.data.zones}
              onSave={(body) => {
                const changed = diff(treeBody(treeForm(tree)), body);
                if (Object.keys(changed).length) void r.change({ type: 'update', kind: 'tree', id: tree.id, body: changed });
                setMode('view');
              }}
              onCancel={() => setMode('view')}
            />
          ) : (
            <View style={styles.details}>
              {tree.notes ? <Text style={styles.note}>{tree.notes}</Text> : null}
              <AuditText row={tree} />
            </View>
          )}
        </RecordCard>

        {r.can.trees && mode !== 'edit' ? (
          <View style={styles.quick}>
            <Heading en="Health now" hi="अभी सेहत" />
            <Chips label="Health now" options={HEALTH} value={tree.health} onChange={(h) => setHealth(h as TreeHealth | null)} />
          </View>
        ) : null}

        {r.can.plantings ? (
          mode === 'check' ? (
            <RecordCard title="New check" open>
              <CheckEditor health={tree.health} onSave={saveCheck} onCancel={() => setMode('view')} />
            </RecordCard>
          ) : (
            <AddButton label="Add a check" onPress={() => setMode('check')} testID="new-check" />
          )
        ) : null}

        <Heading en={`Checks (${checks.length})`} hi="जाँच" />
        {checks.length === 0 ? <Muted>No checks yet.</Muted> : null}
        {checks.map((k) => (
          <View key={k.id} style={[styles.check, r.pending.has(k.id) && styles.checkPending]}>
            <View style={styles.dot} />
            <View style={styles.checkBody}>
              <Text style={styles.checkDate}>
                {formatDate(k.checkDate)} · {agoLabel(k.checkDate)}
              </Text>
              {k.notes ? <Text style={styles.note}>{k.notes}</Text> : null}
              <Thumbs urls={k.photos.map((p) => p.url)} />
              <Text style={styles.by}>
                By {k.enteredByLabel}
                {r.pending.has(k.id) ? ' · waiting to send' : ''}
              </Text>
              {r.errors.get(k.id) ? <Text style={styles.error}>Not accepted: {r.errors.get(k.id)}</Text> : null}
            </View>
          </View>
        ))}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  details: { gap: 8, paddingBottom: 10 },
  note: { fontSize: 14, color: c.text },
  quick: { gap: 8 },
  check: { flexDirection: 'row', gap: 12, backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, padding: 12 },
  checkPending: { borderLeftWidth: 4, borderLeftColor: c.badgeBg },
  dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: c.primary, marginTop: 4 },
  checkBody: { flex: 1, gap: 6 },
  checkDate: { fontSize: 15, fontWeight: '700', color: c.text },
  by: { fontSize: 12.5, color: c.muted },
  error: { fontSize: 13, color: c.errorText },
});
