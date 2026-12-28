import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, Image, Modal, StyleSheet, View, useWindowDimensions, type ImageStyle, type NativeScrollEvent, type NativeSyntheticEvent, type StyleProp } from 'react-native';
import { Icon, IconButton, Text, TouchableRipple } from 'react-native-paper';
import { isAudioUri, isVideoUri } from '../lib/media';
import { useShownUri } from '../lib/photoFiles';
import { saveAhead, savedUri, useSavedPhoto } from '../lib/savedPhotos';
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
 * from the phone's copy). A server photo is kept on the phone the first time
 * it is shown (lib/savedPhotos.ts) and comes from there ever after.
 * `onError` fires when it can't be shown (e.g. an old link that isn't an
 * image), so lists can leave it out.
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
  const video = props.video ?? isVideoUri(props.uri);
  const shown = useShownUri(props.uri);
  // A video's tile never downloads anything.
  const { uri, failed } = useSavedPhoto(shown && !video ? sizedUri(shown, props.size ?? 'tile') : undefined);
  if (video) {
    return (
      <View style={[props.style, styles.video]} accessibilityLabel={`${props.label}, video`} testID="video-tile">
        <Icon source="play-circle" size={32} color="#fff" />
      </View>
    );
  }
  if (!uri) return <View style={[props.style, props.contain ? null : styles.missing]} accessibilityLabel={props.label} />;
  return (
    <Image
      source={{ uri }}
      style={props.style}
      accessibilityLabel={props.label}
      resizeMode={props.contain ? 'contain' : 'cover'}
      blurRadius={props.blur}
      fadeDuration={0}
      onError={() => {
        if (!failed()) props.onError?.();
      }}
      onLoad={props.onLoad}
    />
  );
}

/** Fetch these photos' full-screen copies onto the phone ahead of time, in this order (videos and unsent photos are skipped). */
export function prefetchFull(...uris: string[]): void {
  saveAhead(uris.filter((u) => !isVideoUri(u) && !isAudioUri(u)).map((u) => sizedUri(u, 'full')));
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

/** The viewer fetches this many photos after the one shown, and this many before it. */
export const AHEAD = 8;
export const BEHIND = 3;
/** "Show" moves on by itself after this long (ms). */
export const SHOW_MS = 4_000;

/**
 * Full-screen photos: swipe left or right like the phone's own gallery (or
 * use the arrows). The next `AHEAD` and previous `BEHIND` photos are fetched
 * onto the phone while one is being looked at, so sliding on never waits.
 * `footer` draws under the photo instead of a caption (labels) and `corner`
 * at the top left (the star). With `play` the photos move on by themselves
 * until a finger or an arrow takes over. `onNearEnd` asks for more photos.
 */
export function PhotoViewer(props: {
  uris: string[];
  start: number;
  onClose: () => void;
  captions?: string[];
  footer?: (index: number) => ReactNode;
  corner?: (index: number) => ReactNode;
  play?: boolean;
  onNearEnd?: () => void;
}) {
  const { uris } = props;
  const [at, setI] = useState(props.start);
  // The list can get shorter while open (a photo that can't be shown drops out).
  const i = Math.min(at, uris.length - 1);
  const { width, height: tall } = useWindowDimensions();
  // Pages need a height of their own: inside a sideways list, "100%" is nothing (all black).
  const height = Math.round(tall * (props.footer ? 0.7 : 0.8));
  const pages = useRef<FlatList<string>>(null);
  // Where the pages open. Not `i`: a list whose start moves with the finger jumps. A new width
  // (the browser window resized) lays the pages out again, starting at the photo being looked at.
  const [opened, setOpened] = useState({ width, at: props.start });
  if (opened.width !== width) setOpened({ width, at: i });
  const many = uris.length > 1;
  useEffect(() => {
    prefetchFull(...uris.slice(i, i + AHEAD + 1), ...uris.slice(Math.max(0, i - BEHIND), i).reverse());
  }, [uris, i]);

  function onScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
    const page = Math.round(e.nativeEvent.contentOffset.x / width);
    setI(Math.min(uris.length - 1, Math.max(0, page)));
  }
  const go = useCallback((to: number) => pages.current?.scrollToOffset({ offset: to * width, animated: true }), [width]);
  const step = (to: number) => {
    setPlaying(false);
    go(to);
  };

  const [playing, setPlaying] = useState(!!props.play);
  const last = i >= uris.length - 1;
  useEffect(() => {
    if (!playing || last) return;
    const timer = setTimeout(() => go(i + 1), SHOW_MS);
    return () => clearTimeout(timer);
  }, [playing, last, i, go]);

  const { onNearEnd } = props;
  const nearEnd = i + AHEAD >= uris.length;
  useEffect(() => {
    if (nearEnd) onNearEnd?.();
  }, [nearEnd, onNearEnd]);

  return (
    <Modal visible transparent={false} animationType="fade" onRequestClose={props.onClose}>
      <View style={styles.viewer} testID="photo-viewer">
        <View style={{ height }}>
          <FlatList
            key={opened.width}
            ref={pages}
            testID="photo-pages"
            data={uris}
            extraData={i}
            keyExtractor={(u, n) => `${n}:${u}`}
            renderItem={({ item, index }) => <PhotoPage uri={item} label={`${index + 1} of ${uris.length}`} width={width} height={height} active={index === i} />}
            getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
            initialScrollIndex={opened.at}
            initialNumToRender={1}
            windowSize={5}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onScroll={onScroll}
            onScrollBeginDrag={() => setPlaying(false)}
            scrollEventThrottle={16}
          />
        </View>
        {props.footer?.(i)}
        {props.captions?.[i] ? <Text style={styles.caption}>{props.captions[i]}</Text> : null}
        <View style={styles.bar}>
          {many ? <IconButton icon="chevron-left" iconColor="#fff" size={32} accessibilityLabel="Previous photo" disabled={i === 0} onPress={() => step(i - 1)} /> : <View />}
          {many ? <Text style={styles.count}>{`${i + 1} / ${uris.length}`}</Text> : null}
          {many ? <IconButton icon="chevron-right" iconColor="#fff" size={32} accessibilityLabel="Next photo" disabled={i === uris.length - 1} onPress={() => step(i + 1)} /> : <View />}
        </View>
        <IconButton icon="close" iconColor="#fff" size={30} accessibilityLabel="Close photo" onPress={props.onClose} style={styles.close} />
        {props.corner ? <View style={styles.corner}>{props.corner(i)}</View> : null}
      </View>
    </Modal>
  );
}

/**
 * One page of the viewer. A photo not on the phone yet shows its tile at
 * once (softened) while the sharp copy loads on top, never a black screen.
 * A video's player is there only while its page is the one shown.
 */
function PhotoPage(props: { uri: string; label: string; width: number; height: number; active: boolean }) {
  const { uri } = props;
  const [loading, setLoading] = useState(() => !savedUri(sizedUri(uri, 'full')));
  const done = () => setLoading(false);
  const page = { width: props.width, height: props.height };
  if (isVideoUri(uri)) {
    return <View style={page}>{props.active ? <VideoPlayer uri={uri} label={`Video ${props.label}`} /> : null}</View>;
  }
  return (
    <View style={page}>
      {loading ? (
        <>
          <PhotoImage uri={uri} label="Loading photo" style={StyleSheet.absoluteFill} contain blur={2} />
          <ActivityIndicator color="#fff" style={styles.loading} accessibilityLabel="Loading the sharp photo" />
        </>
      ) : null}
      <PhotoImage uri={uri} label={`Photo ${props.label}`} style={StyleSheet.absoluteFill} contain size="full" onLoad={done} />
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  media: { gap: 6 },
  thumb: { borderRadius: radius.sm, backgroundColor: '#E5E7E1' },
  missing: { backgroundColor: '#E5E7E1' },
  video: { backgroundColor: '#2B2F2A', alignItems: 'center', justifyContent: 'center' },
  viewer: { flex: 1, backgroundColor: '#000', justifyContent: 'center' },
  loading: { position: 'absolute', alignSelf: 'center', top: '48%' },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12 },
  count: { color: '#fff', fontSize: 16 },
  caption: { color: '#fff', fontSize: 15, paddingHorizontal: 16, paddingTop: 8, textAlign: 'center' },
  close: { position: 'absolute', top: 40, right: 8 },
  corner: { position: 'absolute', top: 40, left: 8 },
});
