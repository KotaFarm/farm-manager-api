import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, Modal, StyleSheet, View, type ImageStyle, type StyleProp } from 'react-native';
import { Icon, IconButton, Text, TouchableRipple } from 'react-native-paper';
import { isAudioUri, isVideoUri } from '../lib/media';
import { useShownUri } from '../lib/photoFiles';
import { radius } from './theme';
import { VideoPlayer } from './VideoPlayer';
import { VoicePlayer } from './VoicePlayer';

/**
 * Tiles get a 400 px copy, full screen a 1280 px WebP one, made ahead of
 * time (src/modules/uploads/photo-sizes.service.ts in the API).
 */
export const PHOTO_WIDTH = { tile: 400, full: 1280 } as const;
export type PhotoSize = keyof typeof PHOTO_WIDTH;

/**
 * The address of a smaller copy of a server photo: our signed photo links
 * (`…/v1/photos?p=…&e=…&s=…`) take `&w=`. Anything else (a photo still on
 * the phone, an old outside link) is shown as it is.
 */
export function sizedUri(uri: string, size: PhotoSize): string {
  return /\/v1\/photos\?p=[^#]*&s=/.test(uri) && !/[?&]w=/.test(uri) ? `${uri}&w=${PHOTO_WIDTH[size]}` : uri;
}

/**
 * One photo: a server link, or a photo still waiting on the phone (shown
 * from the phone's copy). `onError` fires when it can't be shown (e.g. an
 * old link that isn't an image), so lists can leave it out.
 */
export function PhotoImage(props: {
  uri: string;
  style: StyleProp<ImageStyle>;
  label: string;
  contain?: boolean;
  size?: PhotoSize;
  blur?: number;
  onError?: () => void;
  onLoad?: () => void;
  /** A video (default: known from its address). Shown as a tile with ▶; it never downloads the video. */
  video?: boolean;
}) {
  const shown = useShownUri(props.uri);
  if (props.video ?? isVideoUri(props.uri)) {
    return (
      <View style={[props.style, styles.video]} accessibilityLabel={`${props.label}, video`} testID="video-tile">
        <Icon source="play-circle" size={32} color="#fff" />
      </View>
    );
  }
  if (!shown) return <View style={[props.style, styles.missing]} accessibilityLabel={props.label} />;
  return (
    <Image
      source={{ uri: sizedUri(shown, props.size ?? 'tile') }}
      style={props.style}
      accessibilityLabel={props.label}
      resizeMode={props.contain ? 'contain' : 'cover'}
      blurRadius={props.blur}
      onError={props.onError}
      onLoad={props.onLoad}
    />
  );
}

/** Start fetching a photo's full-screen copy (on finger-down, before the tap ends). */
export function prefetchFull(uri: string): void {
  if (/\/v1\/photos\?/.test(uri) && !isVideoUri(uri)) Promise.resolve(Image.prefetch(sizedUri(uri, 'full'))).catch(() => undefined);
}

/** Photos that failed to show, so a list can leave them out instead of a blank tile. */
export function useBrokenPhotos(): [Set<string>, (key: string) => void] {
  const [broken, setBroken] = useState<Set<string>>(() => new Set());
  const mark = useCallback((key: string) => setBroken((b) => (b.has(key) ? b : new Set(b).add(key))), []);
  return [broken, mark];
}

/**
 * A row of small photos; tap one to see them full screen. Voice notes ride
 * on the same list (lib/media.ts `isAudioUri`): each shows above the row as
 * a ▶ player.
 */
export function PhotoStrip(props: { uris: string[]; size?: number; label?: string; testID?: string }) {
  const [open, setOpen] = useState<number | null>(null);
  const [broken, markBroken] = useBrokenPhotos();
  const voices = props.uris.filter(isAudioUri);
  const uris = props.uris.filter((u) => !broken.has(u) && !isAudioUri(u));
  const size = props.size ?? 72;
  const label = props.label ?? 'Photo';
  const strip = uris.length ? (
    <View style={styles.strip} testID={props.testID}>
      {uris.map((u, i) => (
        <TouchableRipple key={u} accessibilityRole="imagebutton" accessibilityLabel={`${label} ${i + 1} of ${uris.length}, open`} onPressIn={() => prefetchFull(u)} onPress={() => setOpen(i)} borderless style={{ borderRadius: radius.sm }}>
          <PhotoImage uri={u} label={label} style={[styles.thumb, { width: size, height: size }]} onError={() => markBroken(u)} />
        </TouchableRipple>
      ))}
      {open !== null ? <PhotoViewer uris={uris} start={open} onClose={() => setOpen(null)} /> : null}
    </View>
  ) : null;
  if (!voices.length) return strip;
  return (
    <View style={styles.media}>
      {voices.map((v) => (
        <VoicePlayer key={v} uri={v} />
      ))}
      {strip}
    </View>
  );
}

/**
 * Full-screen photos with previous / next. The tile already on the phone
 * shows at once (softened) while the sharp copy loads on top of it, so a tap
 * never opens onto a black screen.
 */
export function PhotoViewer(props: { uris: string[]; start: number; onClose: () => void; captions?: string[] }) {
  const [i, setI] = useState(props.start);
  const [sharp, setSharp] = useState<string | null>(null);
  const many = props.uris.length > 1;
  const { uris } = props;
  const uri = uris[i];
  const video = isVideoUri(uri);
  // Fetch the photos either side, so "next" shows at once.
  useEffect(() => {
    for (const u of [uris[i - 1], uris[i + 1]]) if (u) prefetchFull(u);
  }, [uris, i]);
  return (
    <Modal visible transparent={false} animationType="fade" onRequestClose={props.onClose}>
      <View style={styles.viewer} testID="photo-viewer">
        <View style={styles.full}>
          {video ? <VideoPlayer key={uri} uri={uri} label={`Video ${i + 1} of ${uris.length}`} /> : null}
          {!video && sharp !== uri ? (
            <>
              <PhotoImage key={`tile:${uri}`} uri={uri} label="Loading photo" style={StyleSheet.absoluteFill} contain blur={2} />
              <ActivityIndicator color="#fff" style={styles.loading} accessibilityLabel="Loading the sharp photo" />
            </>
          ) : null}
          {video ? null : <PhotoImage key={uri} uri={uri} label={`Photo ${i + 1} of ${uris.length}`} style={StyleSheet.absoluteFill} contain size="full" onLoad={() => setSharp(uri)} />}
        </View>
        {props.captions?.[i] ? <Text style={styles.caption}>{props.captions[i]}</Text> : null}
        <View style={styles.bar}>
          {many ? <IconButton icon="chevron-left" iconColor="#fff" size={32} accessibilityLabel="Previous photo" disabled={i === 0} onPress={() => setI(i - 1)} /> : <View />}
          {many ? <Text style={styles.count}>{`${i + 1} / ${props.uris.length}`}</Text> : null}
          {many ? <IconButton icon="chevron-right" iconColor="#fff" size={32} accessibilityLabel="Next photo" disabled={i === props.uris.length - 1} onPress={() => setI(i + 1)} /> : <View />}
        </View>
        <IconButton icon="close" iconColor="#fff" size={30} accessibilityLabel="Close photo" onPress={props.onClose} style={styles.close} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  strip: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  media: { gap: 6 },
  thumb: { borderRadius: radius.sm, backgroundColor: '#E5E7E1' },
  missing: { backgroundColor: '#E5E7E1' },
  video: { backgroundColor: '#2B2F2A', alignItems: 'center', justifyContent: 'center' },
  viewer: { flex: 1, backgroundColor: '#000', justifyContent: 'center' },
  full: { width: '100%', height: '80%' },
  loading: { position: 'absolute', alignSelf: 'center', top: '48%' },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12 },
  count: { color: '#fff', fontSize: 16 },
  caption: { color: '#fff', fontSize: 15, paddingHorizontal: 16, paddingTop: 8, textAlign: 'center' },
  close: { position: 'absolute', top: 40, right: 8 },
});
