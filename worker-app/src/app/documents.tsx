import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Text } from 'react-native-paper';
import { AddFab } from '../components/ownerNav';
import { EditSheet, OfflineLine, PickChips } from '../components/records';
import { SetupRow } from '../components/FarmSetup';
import { Banner, Button, Header, Heading, Screen, TextField } from '../components/ui';
import { ownerColors as colors } from '../components/theme';
import { DOCUMENT_SOURCES, pickDocumentFile } from '../lib/documentFile';
import { DOCUMENT_KINDS, kindLabel } from '../lib/farmKinds';
import { useOwner } from '../lib/owner';
import { farmCan } from '../lib/permissions';
import { todayISO } from '../lib/draft';
import { daysSince, formatDate } from '../lib/records/format';
import { modeBadge } from '../lib/records/access';
import { useFarmDocuments, type PickedFile } from '../lib/useFarmDocuments';
import { useFarmSetup } from '../lib/useFarmSetup';
import type { DocumentInput, FarmAsset, FarmDocument, ManagedZone } from '../lib/types';

const KIND_OPTIONS = Object.entries(DOCUMENT_KINDS).map(([value, en]) => ({ value, en }));
/** Kinds people don't pick: written by the app itself (Claude's farm review). Offered only on a document that already has one. */
const MADE_BY_APP = ['ai_review'];
/** Expiry dates closer than this are called out. */
const SOON_DAYS = 60;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A year that is never this one, so `formatDate` always writes the year: papers are kept for years. */
const WITH_YEAR = new Date('1970-01-01T00:00:00Z');

/** "19 Oct 2026" (the date on the paper) or "Added 14 Dec 2026" (the farm's day it was added). */
function documentDate(d: FarmDocument): string {
  return d.datedOn ? formatDate(d.datedOn.slice(0, 10), WITH_YEAR) : `Added ${formatDate(todayISO(new Date(d.createdAt)), WITH_YEAR)}`;
}

/** "Expires 31 Mar 2027 (soon)", or null. */
function expiryLine(d: FarmDocument): string | null {
  if (!d.expiresOn) return null;
  const left = -daysSince(d.expiresOn);
  return left < 0 ? `Expired ${formatDate(d.expiresOn)}` : `Expires ${formatDate(d.expiresOn)}${left <= SOON_DAYS ? ' (soon)' : ''}`;
}

/** The list row's line: its date first (Gagan, Dec 2026: "clearly show date"), then the kind and any expiry. */
function documentLine(d: FarmDocument): string {
  return [documentDate(d), kindLabel(DOCUMENT_KINDS, d.kind), expiryLine(d)].filter(Boolean).join(' · ');
}

/**
 * More → Farm setup → Documents (Owners only): the farm's papers (land
 * records, leases, organic certificates, electricity connection…), each a
 * PDF or a photo kept privately, with a kind, an optional expiry date, and
 * the zone or infrastructure item it is about. Straight to the API, and not
 * kept on the phone.
 */
export default function DocumentsScreen() {
  const router = useRouter();
  const owner = useOwner();
  const docs = useFarmDocuments();
  const setup = useFarmSetup();
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!owner.ready) return null;
  if (!owner.farm) return <Redirect href="/" />;
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/more'));
  if (!farmCan(owner.farm, 'setup:write')) {
    return (
      <Screen mode="owner" tab="menu">
        <Header badge={modeBadge(owner.farm.role)} title="Documents" onBack={leave} />
        <View style={styles.body}>
          <Banner tone="info">{"Only the farm's Owners can see its documents."}</Banner>
        </View>
      </Screen>
    );
  }
  const all = docs.documents ?? [];
  const open = all.find((d) => d.id === openId) ?? null;
  const zones = (setup.zones ?? []).filter((z) => z.active);
  const assets = (setup.assets ?? []).filter((a) => a.active);
  const done = (message: string) => {
    setAdding(false);
    setOpenId(null);
    setNotice(message);
  };

  return (
    <Screen mode="owner" tab="menu" fab={adding ? null : <AddFab label="Document" onPress={() => setAdding(true)} testID="new-document" />}>
      <Header badge={modeBadge(owner.farm.role)} title="Documents" onBack={leave} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {docs.error ? <Banner tone="error">{docs.error}</Banner> : null}
        {docs.offline ? <OfflineLine saved={false} onPress={() => void docs.refresh()} /> : null}
        {notice ? <Banner tone="info">{notice}</Banner> : null}
        {!docs.documents ? (
          docs.offline ? null : <ActivityIndicator color={colors.primary} />
        ) : (
          <View style={styles.list}>
            <Heading en={`Documents (${all.length})`} />
            <Text style={styles.muted}>Only Owners can see these. Newest first.</Text>
            {all.length ? null : <Text style={styles.muted}>No documents yet. Tap “+ Document” to add a land record, lease or certificate.</Text>}
            {all.map((d) => (
              <SetupRow key={d.id} id={`document-${d.id}`} name={d.title} sub={documentLine(d)} active onPress={() => setOpenId(d.id)} />
            ))}
          </View>
        )}
      </ScrollView>
      <EditSheet visible={adding} title="Add a document" onClose={() => setAdding(false)}>
        <DocumentForm
          zones={zones}
          assets={assets}
          saveLabel="Add document"
          onSave={async (input, file) => {
            const error = await docs.add(file as PickedFile, input);
            if (!error) done(`${input.title} added.`);
            return error;
          }}
        />
      </EditSheet>
      <EditSheet visible={!!open} title={open?.title ?? ''} onClose={() => setOpenId(null)}>
        {open ? (
          <DocumentDetail
            key={open.id}
            doc={open}
            zones={zones}
            assets={assets}
            onSave={async (input) => {
              const error = await docs.update(open.id, input);
              if (!error) done('Saved.');
              return error;
            }}
            onDelete={async () => {
              const error = await docs.remove(open.id);
              if (!error) done(`${open.title} deleted.`);
              return error;
            }}
          />
        ) : null}
      </EditSheet>
    </Screen>
  );
}

/**
 * Tapping a document shows only what it says (Gagan, Dec 2026: "when I
 * click I should just see summary of doc"): its date, the summary in its
 * notes, and Open file. Changing or deleting it is one tap further, behind
 * Edit.
 */
function DocumentDetail(props: {
  doc: FarmDocument;
  zones: ManagedZone[];
  assets: FarmAsset[];
  onSave: (input: DocumentInput) => Promise<string | null>;
  onDelete: () => Promise<string | null>;
}) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const d = props.doc;

  async function remove() {
    setBusy(true);
    setError(await props.onDelete());
    setBusy(false);
  }

  if (!editing) {
    const expiry = expiryLine(d);
    return (
      <View style={styles.gap}>
        <Text style={styles.date} testID="document-date">{documentDate(d)}</Text>
        {expiry ? <Text style={styles.muted}>{expiry}</Text> : null}
        {d.notes ? <Text style={styles.summary} testID="document-summary">{d.notes}</Text> : <Text style={styles.muted}>No summary yet.</Text>}
        <Button label="Open file" icon="link" onPress={() => void Linking.openURL(d.url)} />
        <Button label="Edit" icon="pencil" variant="secondary" onPress={() => setEditing(true)} />
      </View>
    );
  }

  return (
    <View style={styles.gap}>
      <DocumentForm doc={d} zones={props.zones} assets={props.assets} saveLabel="Save" onSave={(input) => props.onSave(input)} />
      {error ? <Banner tone="error">{error}</Banner> : null}
      {confirming ? (
        <View style={styles.gap}>
          <Banner tone="warn">{`Delete ${d.title} and its file? This can't be undone.`}</Banner>
          <Button label="Yes, delete it" busy={busy} onPress={() => void remove()} />
          <Button label="Cancel" variant="secondary" onPress={() => setConfirming(false)} />
        </View>
      ) : (
        <Button label="Delete document" icon="trash-can-outline" variant="secondary" onPress={() => setConfirming(true)} />
      )}
    </View>
  );
}

/** Title, kind, expiry, zone, item, notes; a new document also needs its file. Resolves to an error message, or null when saved. */
function DocumentForm(props: {
  doc?: FarmDocument;
  zones: ManagedZone[];
  assets: FarmAsset[];
  saveLabel: string;
  onSave: (input: DocumentInput & { title: string }, file: PickedFile | null) => Promise<string | null>;
}) {
  const d = props.doc;
  const [file, setFile] = useState<PickedFile | null>(null);
  const [title, setTitle] = useState(d?.title ?? '');
  const [kind, setKind] = useState<string | null>(d?.kind ?? null);
  const [expires, setExpires] = useState(d?.expiresOn?.slice(0, 10) ?? '');
  const [dated, setDated] = useState(d?.datedOn?.slice(0, 10) ?? '');
  const [zoneId, setZoneId] = useState<string | null>(d?.zoneId ?? null);
  const [assetId, setAssetId] = useState<string | null>(d?.assetId ?? null);
  const [notes, setNotes] = useState(d?.notes ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const badDate = [expires, dated].some((v) => !!v.trim() && !DATE.test(v.trim()));

  async function pick(source: string) {
    const picked = await pickDocumentFile(source);
    if (picked) setFile(picked);
  }

  async function save() {
    setBusy(true);
    setError(
      await props.onSave(
        { title: title.trim(), kind: kind as string, datedOn: dated.trim() || null, expiresOn: expires.trim() || null, zoneId, assetId, notes: notes.trim() || null },
        file,
      ),
    );
    setBusy(false);
  }

  return (
    <View style={styles.gap}>
      {d ? null : (
        <>
          {DOCUMENT_SOURCES.map((s) => (
            <Button key={s.key} label={s.label} icon={s.icon} variant="secondary" onPress={() => void pick(s.key)} />
          ))}
          <Text style={styles.muted} testID="picked-file">
            {file ? `File ready: ${file.name ?? (file.mimeType === 'application/pdf' ? 'PDF' : 'photo')}` : 'No file chosen yet.'}
          </Text>
        </>
      )}
      <TextField label="Title" accessibilityLabel="Document title" placeholder="e.g. Khasra 2026" value={title} onChangeText={setTitle} maxLength={120} />
      <Text style={styles.label}>Kind</Text>
      <PickChips label="Document kind" options={KIND_OPTIONS.filter((o) => !MADE_BY_APP.includes(o.value) || o.value === d?.kind)} value={kind} onChange={setKind} search={false} />
      <TextField label="Date on the document (optional, YYYY-MM-DD)" accessibilityLabel="Date on the document" placeholder="e.g. 2026-10-19" value={dated} onChangeText={setDated} maxLength={10} />
      <TextField label="Expires on (optional, YYYY-MM-DD)" accessibilityLabel="Expires on" placeholder="e.g. 2027-03-31" value={expires} onChangeText={setExpires} maxLength={10} />
      {badDate ? <Text style={styles.bad}>Type the date as YYYY-MM-DD, e.g. 2027-03-31</Text> : null}
      {props.zones.length ? (
        <>
          <Text style={styles.label}>Zone (optional)</Text>
          <PickChips label="Zone" options={props.zones.map((z) => ({ value: z.id, en: z.name }))} value={zoneId} onChange={setZoneId} allowClear />
        </>
      ) : null}
      {props.assets.length ? (
        <>
          <Text style={styles.label}>Infrastructure (optional)</Text>
          <PickChips label="Infrastructure" options={props.assets.map((a) => ({ value: a.id, en: a.name }))} value={assetId} onChange={setAssetId} allowClear />
        </>
      ) : null}
      <TextField label="Notes (optional)" accessibilityLabel="Notes" value={notes} onChangeText={setNotes} maxLength={1000} multiline />
      {error ? <Banner tone="error">{error}</Banner> : null}
      <Button
        label={props.saveLabel}
        icon="check"
        busy={busy}
        disabled={!title.trim() || !kind || badDate || (!d && !file)}
        onPress={() => void save()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16, paddingBottom: 96 }, // room for the + button
  gap: { gap: 10 },
  list: { gap: 8 },
  label: { fontSize: 15, fontWeight: '600', color: colors.text },
  muted: { fontSize: 14, color: colors.muted },
  date: { fontSize: 15, fontWeight: '600', color: colors.text },
  summary: { fontSize: 16, lineHeight: 24, color: colors.text },
  bad: { fontSize: 14, color: colors.errorText },
});
