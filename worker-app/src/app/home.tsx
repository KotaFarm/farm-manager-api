import { PhotoStrip } from '../components/Photos';
import { UploadLine, UploadThumbs } from '../components/UploadStatus';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Icon, Surface, Text } from 'react-native-paper';
import { Banner, Button, Header, Heading, Screen, Tap, TextLink, Tile } from '../components/ui';
import { TOUCH, colors, radius } from '../components/theme';
import { whileOpen } from '../lib/liveRefresh';
import { api } from '../lib/api';
import { bi, getLang, useLang } from '../lib/lang';
import { LangChooser } from '../components/LangChooser';
import { MyName } from '../components/MyName';
import { pullToRefresh, useSavedNotice } from '../components/records';
import { takeJustSaved } from '../lib/justSaved';
import { todayISO } from '../lib/draft';
import { formatKg } from '../lib/harvest';
import { formatDate } from '../lib/records/format';
import { discard, enqueue, listPending, syncOutbox, type PendingEntry } from '../lib/outbox';
import { newClientId } from '../lib/device';
import { FixSheet } from '../components/FixSheet';
import { useOwner } from '../lib/owner';
import { PREVIEW_ONLY, previewing } from '../lib/preview';
import { useSession } from '../lib/session';
import { useAfterSignIn } from '../lib/useSignIn';
import { SCREEN_HELP, saySaved } from '../lib/speak';
import { KEYS } from '../lib/storage';
import { useSaved } from '../lib/useSaved';
import { workerCan } from '../lib/permissions';
import type { ActivityView, FarmHarvestView, HarvestFix, HarvestView } from '../lib/types';
import { workerDay, type DayItem } from '../lib/workerDay';
import { useTopUpdaters } from '../lib/topUpdaters';
import { forgetWorkerPush, registerWorkerPush } from '../lib/push';
import { TopUpdatersCard } from '../components/Trophy';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Today: today's hours, big Add buttons, and each entry marked sent or waiting for signal. */
export default function HomeScreen() {
  const router = useRouter();
  useLang();
  const { session, setSession, setDevice } = useSession();
  // Last time's lists show at once (and with no signal); the server's answer replaces them.
  const me = session ? `${session.farm.id}.${session.worker.id}` : null;
  const [recent, setRecent] = useSaved<ActivityView[]>(me && `${KEYS.reads}.myWork.${me}`, []);
  const [harvests, setHarvests] = useSaved<HarvestView[]>(me && `${KEYS.reads}.myHarvests.${me}`, []);
  // Everyone's harvests of the last two days (Gagan, Dec 2026: Sonu saved one Prabha had already saved):
  // shown read only, and Add harvest warns from them.
  const [farmHarvests, setFarmHarvests] = useSaved<FarmHarvestView[]>(me && `${KEYS.reads}.farmHarvests.${me}`, []);
  const [pending, setPending] = useState<PendingEntry[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [fixing, setFixing] = useState<DayItem | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  // Earlier: one line per entry; the one tapped opens in full (Gagan, Dec 2026 mockups).
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  // Last week's trophy (the API picks the winners); saved copy first.
  const stars = useTopUpdaters(() => api.topUpdaters((session as NonNullable<typeof session>).token), me && workerCan(session, 'field:read') ? `${KEYS.reads}.topUpdaters.${me}` : null);
  // The Monday "your week" message: this phone registers once per sign-in (phones only; never during "View as").
  const signedIn = useRef(session?.token);
  useEffect(() => {
    signedIn.current = session?.token;
  });
  useEffect(() => {
    if (!me || previewing()) return;
    registerWorkerPush(signedIn.current as string).catch(() => undefined); // no signal or refused: next sign-in
  }, [me]);
  const owner = useOwner();
  const afterSignIn = useAfterSignIn();
  const { notify, notice } = useSavedNotice(bi('Undo', 'वापस'));
  // The saved lists, for Undo when there is no signal to fetch them.
  const latest = useRef({ recent, harvests });
  useEffect(() => {
    latest.current = { recent, harvests };
  }, [recent, harvests]);

  /** Send what waits, then fetch this worker's lists (returned; null when offline or signed out). */
  const refresh = useCallback(async (): Promise<{ recent: ActivityView[]; harvests: HarvestView[] } | null> => {
    // Only called once signed in (the focus effect and the screen check first).
    const me = session as NonNullable<typeof session>;
    setSyncing(true);
    const result = await syncOutbox(me.token, me.worker.id);
    setPending(await listPending(me.worker.id));
    if (result.needsLogin) {
      await setSession(null);
      router.replace('/');
      return null;
    }
    // Waiting entries say so on their own card; only good news needs a line.
    setStatus(result.sent > 0 ? bi(`${plural(result.sent, 'entry', 'entries')} sent`, `${result.sent} भेज दिया`) : null);
    try {
      // Only ask for what this worker may see.
      const sees = workerCan(me, 'field:read');
      const [work, picked, farm] = await Promise.all([
        sees ? api.recentActivities(me.token) : [],
        sees ? api.recentHarvests(me.token, 10) : [],
        // The farm's list is extra: an API without it must not stop the rest.
        sees ? api.farmHarvests(me.token).catch(() => null) : [],
      ]);
      setRecent(work);
      setHarvests(picked);
      if (farm) setFarmHarvests(farm);
      setSyncing(false);
      return { recent: work, harvests: picked };
    } catch {
      // Offline: keep showing what we had.
      setSyncing(false);
      return null;
    }
  }, [session, setSession, router, setRecent, setHarvests, setFarmHarvests]);

  useFocusEffect(
    useCallback(() => {
      if (!session) return;
      const by = session.worker.id;
      /**
       * Take back the entry just saved: still on the phone → dropped; already
       * sent → a delete goes through the outbox like any fix.
       */
      async function undo(clientId: string) {
        // Send first (a sent entry then shows in the fresh lists with its id).
        const lists = (await refresh()) ?? latest.current;
        if ((await listPending(by)).some((e) => e.payload.clientId === clientId)) await discard(clientId);
        else {
          const work = lists.recent.find((a) => a.clientId === clientId);
          const sent = work ?? lists.harvests.find((h) => h.clientId === clientId);
          if (sent) {
            const kind = work ? 'delete-work' : 'delete-harvest';
            await enqueue({ kind, id: sent.id, payload: { clientId: newClientId() }, photos: [], queuedAt: new Date().toISOString(), by });
          }
        }
        await refresh();
      }
      const saved = takeJustSaved();
      if (saved) {
        notify(bi(`Saved: ${saved.label}`, 'सेव हो गया'), () => void undo(saved.clientId));
        // Said aloud too, for workers who can't read the notice.
        void saySaved();
      }
      void refresh();
      return whileOpen(refresh);
    }, [session, refresh, notify]),
  );

  if (!session) return <Redirect href="/" />;
  const worker = session;

  /** "View as" preview: say nothing is saved instead of changing anything. */
  function previewOnly(): boolean {
    if (!previewing()) return false;
    setFixing(null);
    setStatus(PREVIEW_ONLY);
    return true;
  }

  async function remove(clientId: string) {
    if (previewOnly()) return;
    await discard(clientId);
    setPending(await listPending(worker.worker.id));
  }

  /** Queue a fix of a sent entry (works without signal), then try to send it. */
  async function queueChange(kind: 'delete-work' | 'delete-harvest' | 'fix-harvest', id: string, fix: HarvestFix = {}) {
    await enqueue({ kind, id, payload: { clientId: newClientId(), ...fix }, photos: [], queuedAt: new Date().toISOString(), by: worker.worker.id });
  }

  async function fixHarvest(item: DayItem, fix: HarvestFix) {
    if (previewOnly()) return;
    setFixing(null);
    await queueChange('fix-harvest', item.id as string, fix);
    await refresh();
  }

  async function deleteEntry(item: DayItem, addAgain: boolean) {
    if (previewOnly()) return;
    setFixing(null);
    if (item.id) await queueChange(item.kind === 'work' ? 'delete-work' : 'delete-harvest', item.id);
    else await discard(item.clientId); // still on this phone: just drop it
    if (addAgain) router.push('/add-work');
    await refresh();
  }

  /**
   * Sign out and forget the farm on this phone too, so the next person
   * starts at the sign-in screen (farm code or Google), never at a list of
   * everyone's names. Entries still waiting stay on the phone, marked with
   * this worker, and are sent when they sign in again.
   */
  async function signOut() {
    await forgetWorkerPush(worker.token);
    await setSession(null);
    await setDevice(null);
    router.replace('/');
  }

  async function linkGoogle() {
    setLinkError(null);
    try {
      const result = await owner.linkGoogle(worker.token);
      if (result) await afterSignIn(result);
    } catch (e) {
      setLinkError((e as Error).message);
    }
  }

  const day = workerDay({ pending, work: recent, harvests, today: todayISO() });
  const canAdd = workerCan(session, 'field:write');
  const othersToday = farmHarvests.filter((h) => !h.mine && h.harvestDate.slice(0, 10) === todayISO());

  return (
    <Screen>
      {/* No "Switch" to the name list (it showed everyone's names to guess PINs at, Gagan); Sign out at the bottom forgets the farm instead. */}
      <Header title={`${getLang() === 'en' ? 'Namaste' : 'नमस्ते'}, ${session.worker.name}`} farm={session.farm.name} speak={SCREEN_HELP.home(session.worker.name, day.hours)} />
      <ScrollView testID="home-scroll" contentContainerStyle={styles.body} refreshControl={pullToRefresh(() => void refresh(), colors.primary)}>
        <TopUpdatersCard data={stars} mode="worker" who={me} name={session.worker.name} />
        <Surface elevation={1} style={styles.today}>
          <Text style={styles.todayLabel}>{bi('Today', 'आज')} · {formatDate(todayISO())}</Text>
          <Text testID="today-hours" style={styles.todayValue}>
            {day.hours} h
          </Text>
          <Text style={styles.todayLabel}>{bi('worked today', 'आज के घंटे')}</Text>
          {day.kg > 0 ? (
            <Text testID="today-kg" style={styles.todayKg}>
              {formatKg(day.kg)} {bi('harvested', 'तुड़ाई')}
            </Text>
          ) : null}
        </Surface>

        {canAdd ? (
          <View style={styles.actions}>
            <Tile en="Add work" hi="काम जोड़ें" icon="sprout" onPress={() => router.push('/add-work')} testID="add-work" />
            <Tile en="Add harvest" hi="तुड़ाई जोड़ें" icon="basket" onPress={() => router.push('/add-harvest')} testID="add-harvest" />
            <Tile en="Photo update" hi="फोटो भेजें" icon="camera" onPress={() => router.push('/photo-update')} testID="photo-update" />
          </View>
        ) : null}

        {status ? <Banner tone="info">{status}</Banner> : null}

        <View style={styles.section}>
          <Heading en="Today's entries" hi="आज की एंट्री" />
          {day.today.length === 0 ? <Text style={styles.empty}>{canAdd ? bi('Nothing yet today. Tap “Add work”.', 'आज अभी कुछ नहीं। “काम जोड़ें” दबाएँ।') : bi('Nothing yet today.', 'आज अभी कुछ नहीं।')}</Text> : null}
          {day.today.map((item) => (
            <EntryCard
              key={item.key}
              item={item}
              showDate={item.date !== todayISO()}
              onRemove={() => remove(item.clientId)}
              onFix={canFix(item) ? () => setFixing(item) : undefined}
              onRetry={() => void refresh()}
              busy={syncing}
            />
          ))}
          {pending.length > 0 ? <Button label={bi('Send now', 'अभी भेजें')} variant="secondary" icon="sync" onPress={refresh} busy={syncing} /> : null}
        </View>

        {othersToday.length > 0 ? (
          <View style={styles.section} testID="others-harvests">
            <Heading en="Harvests by others today" hi="आज दूसरों की तुड़ाई" />
            {othersToday.map((h) => (
              <View key={h.id} style={styles.card} accessible accessibilityLabel={`${h.crop.name}, ${formatKg(h.weightKg)}, ${h.enteredByLabel}`}>
                <View style={styles.cardTop}>
                  <Icon source="basket" size={20} color={colors.primary} />
                  <Text style={styles.cardTitle}>
                    {h.crop.name}
                    {h.crop.localName ? ` · ${h.crop.localName}` : ''}
                  </Text>
                  <Text style={styles.cardHours}>{formatKg(h.weightKg)}</Text>
                </View>
                <Text style={styles.cardNote}>{bi(`By ${h.enteredByLabel}`, `${h.enteredByLabel} ने सेव किया`)}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {day.earlier.length > 0 ? (
          <View style={styles.section}>
            <Heading en="Earlier" hi="पहले" />
            <Surface elevation={0} style={styles.earlier} testID="earlier">
              {day.earlier.slice(0, showAll ? undefined : EARLIER_ROWS).map((item) =>
                openKey === item.key ? (
                  <EntryCard key={item.key} item={item} showDate onFix={canFix(item) ? () => setFixing(item) : undefined} onClose={() => setOpenKey(null)} />
                ) : (
                  <EarlierRow key={item.key} item={item} onPress={() => setOpenKey(item.key)} />
                ),
              )}
            </Surface>
            {!showAll && day.earlier.length > EARLIER_ROWS ? (
              <TextLink label={bi(`Show more (${day.earlier.length - EARLIER_ROWS})`, `और दिखाएँ (${day.earlier.length - EARLIER_ROWS})`)} icon="chevron-down" onPress={() => setShowAll(true)} />
            ) : null}
          </View>
        ) : null}

        {owner.enabled && !session.google ? (
          <View style={styles.link} testID="link-google">
            <Text style={styles.empty}>{bi('Sign in with Google next time instead of your PIN', 'अगली बार Google से लॉग इन करें')}</Text>
            {linkError ? <Banner tone="error">{linkError}</Banner> : null}
            <TextLink label={bi('Link Google', 'Google जोड़ें')} icon="google" onPress={linkGoogle} />
          </View>
        ) : null}
        <View style={styles.link}>
          <MyName />
        </View>
        <View style={styles.link}>
          <LangChooser />
        </View>
        <View style={styles.link}>
          {signingOut ? (
            <Surface elevation={1} style={styles.signOut} testID="sign-out-confirm">
              <Text style={styles.signOutText}>
                {pending.length
                  ? bi(`Sign out? ${plural(pending.length, 'entry', 'entries')} not sent yet will send when you sign in again.`, `लॉग आउट करें? ${pending.length} एंट्री अगली बार लॉग इन पर भेजी जाएँगी।`)
                  : bi('Sign out of this phone?', 'इस फ़ोन से लॉग आउट करें?')}
              </Text>
              <Button label={bi('Yes, sign out', 'हाँ, लॉग आउट')} icon="logout" onPress={signOut} testID="sign-out-yes" />
              <Button label={bi('Cancel', 'रद्द करें')} variant="secondary" onPress={() => setSigningOut(false)} />
            </Surface>
          ) : (
            <TextLink label={bi('Sign out', 'लॉग आउट')} icon="logout" onPress={() => setSigningOut(true)} />
          )}
        </View>
      </ScrollView>
      {notice}
      <FixSheet item={fixing} onClose={() => setFixing(null)} onFixHarvest={(i, f) => void fixHarvest(i, f)} onDelete={(i, again) => void deleteEntry(i, again)} />
    </Screen>
  );
}

/** Earlier rows shown before "Show more". */
export const EARLIER_ROWS = 8;

/** "16 Dec · निराई" over "Weeding · Okra Field", hours on the right, ✓ sent. Tap to see it all (and fix it). */
function EarlierRow({ item, onPress }: { item: DayItem; onPress: () => void }) {
  // Earlier entries are all sent ones (workerDay), which always carry `short`.
  const title = item.short as string;
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={`${formatDate(item.date)}, ${title}, ${item.amount}. ${bi('Tap to see', 'देखने के लिए दबाएँ')}`}
      onPress={onPress}
      style={styles.row}
      testID={`earlier-${item.key}`}
    >
      <Icon source={item.kind === 'harvest' ? 'basket' : 'sprout'} size={20} color={colors.primary} />
      <View style={styles.rowText}>
        <Text numberOfLines={1} style={styles.rowTitle}>
          {formatDate(item.date)} · {title}
        </Text>
        {item.shortSub ? (
          <Text numberOfLines={1} style={styles.rowSub}>
            {item.shortSub}
          </Text>
        ) : null}
      </View>
      <Text style={styles.cardHours}>{item.amount}</Text>
      {item.state === 'sent' ? <Icon source="check-circle" size={16} color={colors.primary} /> : <Icon source="cloud-upload-outline" size={16} color={colors.warnText} />}
    </Tap>
  );
}

/** Sent less than 24 hours ago (and no fix waiting), or still waiting on this phone. */
function canFix(item: DayItem): boolean {
  if (item.state === 'refused' || item.changing) return false;
  return item.fixable || (item.state === 'waiting' && !item.id);
}

/** One entry: what, how much, and whether it has reached the farm yet. */
function EntryCard({
  item,
  showDate,
  onRemove,
  onFix,
  onRetry,
  busy,
  onClose,
}: {
  item: DayItem;
  showDate: boolean;
  onRemove?: () => void;
  onFix?: () => void;
  onRetry?: () => void;
  busy?: boolean;
  /** An Earlier entry opened from its one-line row: shows "Close" (and "Fix" when it can be fixed). */
  onClose?: () => void;
}) {
  // Still on the phone with photos: each photo shows where it stands (Gagan, Dec 2026: "how to know if they uploaded").
  const uploading = item.state === 'waiting' && !!item.uploads?.length;
  const photoLabel = item.kind === 'harvest' ? 'Harvest photo' : 'Work photo';
  const card = (
    <>
      <View style={styles.cardTop}>
        <Icon source={item.kind === 'harvest' ? 'basket' : 'sprout'} size={20} color={colors.primary} />
        <Text style={styles.cardTitle}>
          {showDate ? `${formatDate(item.date)} · ` : ''}
          {item.title}
        </Text>
        <Text style={styles.cardHours}>{item.amount}</Text>
        {onFix && !onClose ? <Icon source="pencil" size={18} color={colors.muted} /> : null}
      </View>
      {item.details.map((d) => (
        <Text key={d} style={styles.cardText}>
          {d}
        </Text>
      ))}
      {item.note ? <Text style={styles.cardNote}>{item.note}</Text> : null}
      {uploading ? <UploadThumbs photos={item.uploads as NonNullable<DayItem['uploads']>} size={56} label={photoLabel} /> : null}
      {!uploading && item.photos.length > 0 ? <PhotoStrip uris={item.photos} size={56} label={photoLabel} /> : null}
      {item.state === 'sent' && !showDate ? (
        <View style={styles.mark}>
          <Icon source="check-circle" size={16} color={colors.primary} />
          <Text style={styles.markSent}>{bi('Sent ✓', 'भेज दिया ✓')}</Text>
        </View>
      ) : null}
      {uploading ? <UploadLine photos={item.uploads as NonNullable<DayItem['uploads']>} offline={item.offline} onRetry={onRetry} busy={busy} /> : null}
      {item.state === 'waiting' && !uploading ? (
        <View style={styles.mark}>
          <Icon source="cloud-upload-outline" size={16} color={colors.warnText} />
          <Text style={styles.markWaiting}>{bi('Waiting for signal', 'सिग्नल का इंतज़ार')}</Text>
        </View>
      ) : null}
      {item.state === 'refused' ? (
        <>
          <Text style={styles.cardError}>{bi('Not accepted', 'स्वीकार नहीं हुआ')}: {item.error}</Text>
          <Tap accessibilityRole="button" onPress={onRemove}>
            <Text style={styles.removeText}>{bi('Remove', 'हटाएँ')}</Text>
          </Tap>
        </>
      ) : null}
    </>
  );
  const style = [styles.card, item.state !== 'sent' && styles.cardPending];
  if (onClose) {
    return (
      <View style={[style, styles.opened]} testID={`opened-${item.key}`}>
        {card}
        <View style={styles.openedActions}>
          {onFix ? <TextLink label={bi('Fix', 'ठीक करें')} icon="pencil" onPress={onFix} /> : null}
          <TextLink label={bi('Close', 'बंद करें')} icon="chevron-up" onPress={onClose} />
        </View>
      </View>
    );
  }
  if (!onFix) return <View style={style}>{card}</View>;
  return (
    <Tap accessibilityRole="button" accessibilityLabel={`${item.title}. ${bi('Tap to fix', 'ठीक करने के लिए दबाएँ')}`} onPress={onFix} style={style}>
      {card}
    </Tap>
  );
}

const styles = StyleSheet.create({
  signOut: { borderRadius: radius.lg, padding: 14, gap: 10, backgroundColor: colors.surface, alignSelf: 'stretch' },
  signOutText: { fontSize: 15, color: colors.text },
  body: { padding: 16, gap: 18 },
  section: { gap: 10 },
  actions: { gap: 10 },
  today: { backgroundColor: colors.primary, borderRadius: radius.lg, padding: 16, gap: 2 },
  todayLabel: { color: colors.primaryTint, fontSize: 14, fontWeight: '600' },
  todayValue: { color: colors.onPrimary, fontSize: 40, fontWeight: '800', lineHeight: 46 },
  todayKg: { color: colors.onPrimary, fontSize: 16, fontWeight: '700', marginTop: 6 },
  mark: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  markSent: { fontSize: 13, fontWeight: '700', color: colors.primary },
  markWaiting: { fontSize: 13, fontWeight: '700', color: colors.warnText },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 4 },
  cardPending: { borderColor: '#E8C98F', backgroundColor: '#FFFBF3' },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardTitle: { flex: 1, fontSize: 15, fontWeight: '700', color: colors.text },
  cardHours: { fontSize: 15, fontWeight: '700', color: colors.primary },
  cardText: { fontSize: 14, color: colors.text },
  cardNote: { fontSize: 13, color: colors.muted },
  cardError: { fontSize: 13, color: colors.errorText },
  removeText: { fontSize: 14, fontWeight: '700', color: colors.errorText, minHeight: TOUCH, textAlignVertical: 'center', lineHeight: TOUCH },
  empty: { color: colors.muted, fontSize: 14 },
  earlier: { backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  rowText: { flex: 1 },
  rowTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  rowSub: { fontSize: 13, color: colors.muted },
  opened: { borderWidth: 0, borderRadius: 0, borderBottomWidth: StyleSheet.hairlineWidth, backgroundColor: colors.primaryTint },
  openedActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  link: { gap: 6, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border },
});
