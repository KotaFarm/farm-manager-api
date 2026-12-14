import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon, Surface, Text } from 'react-native-paper';
import { bi, useLang } from '../lib/lang';
import { isAudio, isVideo } from '../lib/media';
import { listPending, ownerMark, sentLabel, type PendingEntry, type PendingPhoto } from '../lib/outbox';
import { sendOwnerEntries } from '../lib/ownerOutbox';
import { SENT_SHOW_MS, photoUpload, recentlySent, useUploadNews } from '../lib/uploadStatus';
import { PhotoImage } from './Photos';
import { radius, useMode, usePalette } from './theme';
import { Tap } from './ui';

/**
 * Where each waiting photo stands, drawn on its thumbnail (Gagan, Dec 2026:
 * photos "disappear" after Send and nobody can tell if they went). Icons
 * first, few words, for workers who read little:
 * - ⏱ grey: waiting on the phone (no signal yet, or its turn hasn't come)
 * - % on a dimmed photo with a bar: going up now
 * - ✓ green: uploaded
 * - ⚠ red: refused; "Try again" on the entry
 */
export type PhotoState = 'waiting' | 'sending' | 'done' | 'failed';

/** A fixed green for "done" in both looks: a tick should read as good news on owner indigo too. */
export const DONE_GREEN = '#1E8E3E';

export function photoState(p: PendingPhoto): { state: PhotoState; progress: number } {
  const s = photoUpload(p.uri);
  if (p.uploadedUrl || s?.state === 'done') return { state: 'done', progress: 1 };
  if (s?.state === 'sending') return { state: 'sending', progress: s.progress };
  if (s?.state === 'failed') return { state: 'failed', progress: 0 };
  return { state: 'waiting', progress: 0 };
}

/** Counts for an entry's line: how many are up, how far the whole lot is. */
export function uploadSummary(photos: PendingPhoto[]): { total: number; done: number; sending: number; failed: number; progress: number } {
  const states = photos.map(photoState);
  const count = (s: PhotoState) => states.filter((x) => x.state === s).length;
  const progress = photos.length ? states.reduce((sum, x) => sum + x.progress, 0) / photos.length : 0;
  return { total: photos.length, done: count('done'), sending: count('sending'), failed: count('failed'), progress };
}

const STATE_LABEL: Record<PhotoState, [string, string]> = {
  waiting: ['waiting to send', 'भेजना बाकी'],
  sending: ['sending', 'भेज रहे हैं'],
  done: ['uploaded', 'पहुँच गई'],
  failed: ['not sent', 'नहीं गई'],
};

/** One waiting photo (or video, or voice note) with its state on it. */
export function UploadThumb({ photo, size = 64, label }: { photo: PendingPhoto; size?: number; label?: string }) {
  const p = usePalette();
  const owner = useMode() === 'owner';
  const { state, progress } = photoState(photo);
  const pct = Math.round(progress * 100);
  const [en, hi] = STATE_LABEL[state];
  const kind = isAudio(photo) ? 'Voice note' : isVideo(photo) ? 'Video' : (label ?? 'Photo');
  return (
    <View
      style={{ width: size, height: size }}
      accessible
      accessibilityLabel={`${kind}, ${owner ? en : bi(en, hi)}${state === 'sending' ? ` ${pct}%` : ''}`}
      testID={`upload-${state}`}
    >
      {isAudio(photo) ? (
        <View style={[styles.fill, styles.voice, { backgroundColor: p.primaryTint }]}>
          <Icon source="microphone" size={size / 2.4} color={p.primary} />
        </View>
      ) : (
        <PhotoImage uri={photo.uri} label={kind} video={isVideo(photo)} style={[styles.fill, { width: size, height: size }]} />
      )}
      {state === 'sending' ? (
        <View style={[styles.fill, styles.dim]}>
          <Text style={styles.pct}>{pct}%</Text>
          <View style={styles.track}>
            <View style={[styles.bar, { width: `${Math.max(4, pct)}%` }]} />
          </View>
        </View>
      ) : null}
      {state === 'waiting' ? <Badge icon="clock-outline" bg="#6B7280" /> : null}
      {state === 'done' ? <Badge icon="check-circle" bg={DONE_GREEN} /> : null}
      {state === 'failed' ? <Badge icon="alert-circle" bg={p.errorText} /> : null}
    </View>
  );
}

function Badge({ icon, bg }: { icon: string; bg: string }) {
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Icon source={icon} size={18} color="#fff" />
    </View>
  );
}

/** A row of waiting photos, each with its state. */
export function UploadThumbs({ photos, size, label }: { photos: PendingPhoto[]; size?: number; label?: string }) {
  useUploadNews();
  return (
    <View style={styles.row} testID="upload-thumbs">
      {photos.map((ph) => (
        <UploadThumb key={ph.uri} photo={ph} size={size} label={label} />
      ))}
    </View>
  );
}

/**
 * One line under an entry's photos: what is happening and, when it
 * stalled, "Try again". `offline` is the entry's last send failing for want
 * of signal.
 */
export function UploadLine(props: { photos: PendingPhoto[]; offline?: boolean; onRetry?: () => void; busy?: boolean }) {
  useUploadNews();
  useLang();
  const p = usePalette();
  const owner = useMode() === 'owner';
  const t = (en: string, hi: string) => (owner ? en : bi(en, hi));
  const s = uploadSummary(props.photos);
  const n = `${s.done}/${s.total}`;
  let icon = 'clock-outline';
  let color = p.warnText;
  let text = t('Waiting for signal', 'सिग्नल का इंतज़ार');
  let retry = !!props.offline;
  if (s.failed) {
    icon = 'alert-circle';
    color = p.errorText;
    text = t(`Photo not sent (${n} sent)`, `फोटो नहीं गई (${n})`);
    retry = true;
  } else if (s.sending) {
    icon = 'cloud-upload-outline';
    color = p.primary;
    text = t(`Sending photos ${n}`, `फोटो भेज रहे हैं ${n}`);
    retry = false;
  } else if (s.total && s.done === s.total) {
    icon = 'cloud-upload-outline';
    color = p.primary;
    text = t('Photos uploaded, saving…', 'फोटो पहुँच गई, सेव हो रहा है…');
  }
  return (
    <View style={styles.lineWrap}>
      <View style={styles.line} testID="upload-line">
        <Icon source={icon} size={18} color={color} />
        <Text style={[styles.lineText, { color }]}>{text}</Text>
        {retry && props.onRetry ? (
          <Tap accessibilityRole="button" accessibilityLabel="Try again" onPress={props.onRetry} disabled={props.busy} style={[styles.retry, { borderColor: color }]} testID="upload-retry">
            <Icon source="refresh" size={18} color={color} />
            <Text style={[styles.retryText, { color }]}>{t('Try again', 'फिर से भेजें')}</Text>
          </Tap>
        ) : null}
      </View>
      {s.sending ? (
        <View style={[styles.track, styles.wholeTrack, { backgroundColor: p.primaryTint }]} accessibilityLabel={`${Math.round(s.progress * 100)}% sent`}>
          <View style={[styles.bar, { width: `${Math.max(3, Math.round(s.progress * 100))}%`, backgroundColor: p.primary }]} />
        </View>
      ) : null}
    </View>
  );
}

/** Owner entries with photos still on this phone, newest last. */
function withPhotos(list: PendingEntry[]): PendingEntry[] {
  return list.filter((e) => e.photos.length > 0 && !e.stuck);
}

/**
 * Owner screens (Today, Photos, Harvest): what this person sent with photos
 * that hasn't reached the farm yet, each photo with its state, and a green
 * "Sent ✓" for `SENT_SHOW_MS` once it has. Shows nothing when nothing
 * waits. Refused entries stay with Needs attention on Today.
 */
export function OwnerUploads(props: { farmId: string | undefined; token: () => Promise<string>; onSent?: () => void }) {
  const news = useUploadNews();
  const [list, setList] = useState<PendingEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [, tick] = useState(0);
  const { farmId, token, onSent } = props;
  const by = farmId ? ownerMark(farmId) : undefined;
  const sent = by ? recentlySent(by) : [];

  useEffect(() => {
    let live = true;
    if (by) void listPending(by).then((l) => live && setList(withPhotos(l)));
    return () => {
      live = false;
    };
  }, [by, news]);

  // Take the "Sent ✓" line away once its time is up, and tell the screen to show the new photos.
  const sentCount = sent.length;
  useEffect(() => {
    if (!sentCount) return;
    onSent?.();
    const timer = setTimeout(() => tick((n) => n + 1), SENT_SHOW_MS);
    return () => clearTimeout(timer);
  }, [sentCount, onSent]);

  // Only shown with entries listed, which needs a farm.
  const retry = useCallback(async () => {
    setBusy(true);
    await sendOwnerEntries(token, farmId as string);
    setBusy(false);
  }, [farmId, token]);

  const p = usePalette();
  if (!list.length && !sent.length) return null;
  return (
    <Surface elevation={1} style={[styles.card, { backgroundColor: p.surface }]} testID="owner-uploads">
      {list.map((e) => (
        <View key={e.payload.clientId} style={styles.entry}>
          <Text style={[styles.title, { color: p.text }]}>{sentLabel(e)}</Text>
          <UploadThumbs photos={e.photos} size={56} />
          <UploadLine photos={e.photos} offline={!!e.lastError} onRetry={() => void retry()} busy={busy} />
        </View>
      ))}
      {sent.map((s) => (
        <View key={s.clientId} style={styles.line} testID="upload-sent">
          <Icon source="check-circle" size={20} color={DONE_GREEN} />
          <Text style={[styles.lineText, { color: DONE_GREEN }]}>
            {s.label} sent · {s.photos} {s.photos === 1 ? 'photo' : 'photos'}
          </Text>
        </View>
      ))}
    </Surface>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: radius.sm },
  voice: { alignItems: 'center', justifyContent: 'center' },
  dim: { backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  pct: { color: '#fff', fontSize: 15, fontWeight: '800' },
  track: { position: 'absolute', left: 4, right: 4, bottom: 4, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.35)', overflow: 'hidden' },
  wholeTrack: { position: 'relative', left: 0, right: 0, bottom: 0, height: 6, marginTop: 6 },
  bar: { height: '100%', backgroundColor: '#fff', borderRadius: 3 },
  badge: { position: 'absolute', right: -6, bottom: -6, width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#fff' },
  lineWrap: { marginTop: 6 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  lineText: { fontSize: 14, fontWeight: '700', flexShrink: 1 },
  retry: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1.5, borderRadius: radius.md, paddingHorizontal: 10, minHeight: 36, marginLeft: 'auto' },
  retryText: { fontSize: 14, fontWeight: '800' },
  card: { borderRadius: radius.lg, padding: 12, gap: 12 },
  entry: { gap: 6 },
  title: { fontSize: 15, fontWeight: '800' },
});
