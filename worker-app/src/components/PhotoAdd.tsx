import { useRef, useState } from 'react';
import { Modal, Platform, StyleSheet, View } from 'react-native';
import { Icon, Surface, Text, TouchableRipple } from 'react-native-paper';
import { VIDEO_MAX_SECONDS, pickMedia, pickPhoto, recordVideo, type Picked } from '../lib/device';
import { bi, useLang } from '../lib/lang';
import { isVideo } from '../lib/media';
import { forgetPhotos, type PendingPhoto } from '../lib/outbox';
import { FeatureTip } from './FeatureTip';
import { PhotoImage } from './Photos';
import { radius, useMode, usePalette } from './theme';
import { Tap } from './ui';

/** Picture tips in the photo sheet. Harvests also ask for the scale in the photo. */
export type PhotoTips = 'general' | 'harvest';

const TIPS: Record<PhotoTips, { emoji: string; en: string; hi: string }[]> = {
  general: [
    { emoji: '☀️', en: 'Daylight', hi: 'रोशनी में' },
    { emoji: '🔍', en: 'Get close', hi: 'पास से' },
    { emoji: '✋', en: 'Hold still', hi: 'हाथ स्थिर' },
  ],
  harvest: [
    { emoji: '☀️', en: 'Daylight', hi: 'रोशनी में' },
    { emoji: '🔍', en: 'Get close', hi: 'पास से' },
    { emoji: '⚖️', en: 'Show the scale', hi: 'तराज़ू दिखाएँ' },
  ],
};

/**
 * "Record video" in the app: not on iPhones yet. The iPhone camera records
 * sound, which needs the microphone permission, and the installed builds
 * have none (`microphonePermission: false` in app.json; adding it is a
 * native change, so a new store build). iPhones pick videos from the
 * gallery instead (record with the Camera app first).
 */
const CAN_RECORD = () => Platform.OS !== 'ios';

/**
 * Longest wait for iOS to say the sheet is gone before the picker opens anyway.
 * Closing takes about 0.3 s; this only covers a dismiss event that never comes.
 */
export const SHEET_GONE_MAX_MS = 800;

/**
 * One photo button for every form: a tap opens a sheet with picture tips,
 * "Take photo" first (the camera; the library if the camera isn't allowed),
 * "Record video" (up to `VIDEO_MAX_SECONDS`; not on iPhones yet, see
 * `CAN_RECORD`) and "From gallery" (photos and
 * videos, several at once). Photos and videos show as thumbnails with ✕ to
 * drop one (its phone copy is deleted); a video too long or too big is
 * left out with a line saying so.
 *
 * On iOS the camera or gallery opens only once the sheet has finished
 * closing (`onDismiss`). Opened sooner, iOS shows the picker on top of the
 * closing sheet and takes it away with it: nothing happens and the pick
 * never returns. That is why "From gallery" did nothing on iPhones (the
 * camera only got away with it because asking for camera access came first).
 */
export function PhotoAdd(props: {
  photos: PendingPhoto[];
  onChange: (photos: PendingPhoto[]) => void;
  tips?: PhotoTips;
  /** Accessibility label of each thumbnail, e.g. "Harvest photo". */
  label?: string;
  /** Button text (English, Hindi). */
  en?: string;
  hi?: string;
}) {
  useLang();
  const p = usePalette();
  const owner = useMode() === 'owner';
  const t = (en: string, hi: string) => (owner ? en : bi(en, hi));
  const [open, setOpen] = useState(false);
  const [skipped, setSkipped] = useState(0);
  const label = props.label ?? 'Photo';
  const close = () => setOpen(false);
  /** What to run once the sheet is gone (iOS). */
  const afterClose = useRef<(() => void) | null>(null);

  function sheetGone() {
    const run = afterClose.current;
    afterClose.current = null;
    run?.();
  }

  /** Closes the sheet, then resolves once it is off the screen. */
  function closeSheet(): Promise<void> {
    if (Platform.OS !== 'ios') {
      close();
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const timer = setTimeout(sheetGone, SHEET_GONE_MAX_MS);
      afterClose.current = () => {
        clearTimeout(timer);
        resolve();
      };
      close();
    });
  }

  async function add(source: 'camera' | 'video' | 'gallery') {
    await closeSheet();
    const got: Picked =
      source === 'gallery' ? await pickMedia() : source === 'video' ? await recordVideo() : { picked: [await pickPhoto()].filter((x) => x !== null), skipped: 0 };
    setSkipped(got.skipped);
    if (got.picked.length) props.onChange([...props.photos, ...got.picked]);
  }

  function drop(uri: string) {
    props.onChange(props.photos.filter((x) => x.uri !== uri));
    void forgetPhotos(props.photos.filter((x) => x.uri === uri));
  }

  const button = props.photos.length ? t('Add another photo', 'एक और फोटो') : t(props.en ?? 'Photo', props.hi ?? 'फोटो');

  return (
    <View style={styles.wrap}>
      {owner ? <FeatureTip id="2026-12-videos" /> : null}
      {props.photos.length ? (
        <View style={styles.thumbs}>
          {props.photos.map((ph) => (
            <View key={ph.uri}>
              <PhotoImage uri={ph.uri} style={styles.thumb} label={label} video={isVideo(ph)} />
              <Tap
                accessibilityRole="button"
                accessibilityLabel={`Remove ${label.toLowerCase()}`}
                onPress={() => drop(ph.uri)}
                style={[styles.drop, { backgroundColor: p.surface, borderColor: p.border }]}
              >
                <Icon source="close" size={16} color={p.text} />
              </Tap>
            </View>
          ))}
        </View>
      ) : null}
      {skipped ? (
        <Text style={[styles.skipped, { color: p.errorText }]} testID="video-skipped">
          {t(
            `${skipped === 1 ? 'A video was' : `${skipped} videos were`} left out: videos can be up to ${VIDEO_MAX_SECONDS} seconds (about 10 s on most Android phones).`,
            `वीडियो ${VIDEO_MAX_SECONDS} सेकंड तक का ही हो सकता है।`,
          )}
        </Text>
      ) : null}
      <Tap
        accessibilityRole="button"
        accessibilityLabel="Add photo"
        testID="add-photo"
        onPress={() => setOpen(true)}
        style={[styles.button, { borderColor: p.primary, backgroundColor: p.surface }]}
      >
        <Icon source="camera" size={26} color={p.primary} />
        <Text style={[styles.buttonText, { color: p.primary }]}>{button}</Text>
      </Tap>

      <Modal visible={open} transparent animationType="slide" onRequestClose={close} onDismiss={sheetGone}>
        <View style={styles.backdrop}>
          <TouchableRipple accessibilityRole="button" accessibilityLabel="Close" onPress={close} style={styles.outside}>
            <View />
          </TouchableRipple>
          <Surface elevation={4} style={[styles.sheet, { backgroundColor: p.surface }]} testID="photo-sheet">
            <Text style={[styles.title, { color: p.text }]}>{t('Add a photo or video', 'फोटो या वीडियो जोड़ें')}</Text>
            <View style={styles.tips} accessibilityLabel="Photo tips">
              {TIPS[props.tips ?? 'general'].map((tip) => (
                <View key={tip.en} style={[styles.tip, { backgroundColor: p.ground }]}>
                  <Text style={styles.tipEmoji}>{tip.emoji}</Text>
                  <Text style={[styles.tipText, { color: p.text }]}>{tip.en}</Text>
                  {owner ? null : <Text style={[styles.tipHi, { color: p.muted }]}>{tip.hi}</Text>}
                </View>
              ))}
            </View>
            <Tap accessibilityRole="button" accessibilityLabel="Take photo" testID="take-photo" onPress={() => void add('camera')} style={[styles.big, { backgroundColor: p.primary }]}>
              <Icon source="camera" size={28} color={p.onPrimary} />
              <Text style={[styles.bigText, { color: p.onPrimary }]}>{t('Take photo', 'फोटो खींचें')}</Text>
            </Tap>
            {CAN_RECORD() ? (
              <Tap accessibilityRole="button" accessibilityLabel="Record video" testID="record-video" onPress={() => void add('video')} style={[styles.big, { backgroundColor: p.primaryTint }]}>
                <Icon source="video" size={28} color={p.primary} />
                <Text style={[styles.bigText, { color: p.primary }]}>{t(`Record video (${VIDEO_MAX_SECONDS} s)`, 'वीडियो बनाएँ')}</Text>
              </Tap>
            ) : null}
            <Tap accessibilityRole="button" accessibilityLabel="From gallery" testID="from-gallery" onPress={() => void add('gallery')} style={[styles.big, { backgroundColor: p.primaryTint }]}>
              <Icon source="image" size={28} color={p.primary} />
              <Text style={[styles.bigText, { color: p.primary }]}>{t('From gallery', 'गैलरी से')}</Text>
            </Tap>
            <Tap accessibilityRole="button" accessibilityLabel="Cancel" onPress={close} style={styles.cancel}>
              <Text style={[styles.cancelText, { color: p.muted }]}>{t('Cancel', 'रद्द करें')}</Text>
            </Tap>
          </Surface>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  thumbs: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  thumb: { width: 72, height: 72, borderRadius: radius.sm },
  drop: { position: 'absolute', top: -8, right: -8, width: 28, height: 28, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  button: { minHeight: 56, borderRadius: radius.lg, borderWidth: 2, borderStyle: 'dashed', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  buttonText: { fontSize: 17, fontWeight: '800' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  outside: { flex: 1 },
  sheet: { borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 16, gap: 12, paddingBottom: 24, width: '100%', maxWidth: 640, alignSelf: 'center' },
  title: { fontSize: 17, fontWeight: '800' },
  tips: { flexDirection: 'row', gap: 8 },
  tip: { flex: 1, borderRadius: radius.md, alignItems: 'center', paddingVertical: 10, paddingHorizontal: 4, gap: 2 },
  tipEmoji: { fontSize: 28 },
  tipText: { fontSize: 12, fontWeight: '700', textAlign: 'center' },
  tipHi: { fontSize: 12, textAlign: 'center' },
  big: { minHeight: 60, borderRadius: radius.lg, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18 },
  bigText: { fontSize: 18, fontWeight: '800' },
  skipped: { fontSize: 14, fontWeight: '600' },
  cancel: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  cancelText: { fontSize: 15, fontWeight: '700' },
});
