import { useCallback, useState } from 'react';
import { Image, Modal, StyleSheet, View, type ImageStyle, type StyleProp } from 'react-native';
import { IconButton, Text, TouchableRipple } from 'react-native-paper';
import { useShownUri } from '../lib/photoFiles';
import { radius } from './theme';

/**
 * One photo: a server link, or a photo still waiting on the phone (shown
 * from the phone's copy). `onError` fires when it can't be shown (e.g. an
 * old link that isn't an image), so lists can leave it out.
 */
export function PhotoImage(props: { uri: string; style: StyleProp<ImageStyle>; label: string; contain?: boolean; onError?: () => void }) {
  const shown = useShownUri(props.uri);
  if (!shown) return <View style={[props.style, styles.missing]} accessibilityLabel={props.label} />;
  return <Image source={{ uri: shown }} style={props.style} accessibilityLabel={props.label} resizeMode={props.contain ? 'contain' : 'cover'} onError={props.onError} />;
}

/** Photos that failed to show, so a list can leave them out instead of a blank tile. */
export function useBrokenPhotos(): [Set<string>, (key: string) => void] {
  const [broken, setBroken] = useState<Set<string>>(() => new Set());
  const mark = useCallback((key: string) => setBroken((b) => (b.has(key) ? b : new Set(b).add(key))), []);
  return [broken, mark];
}

/** A row of small photos; tap one to see them full screen. */
export function PhotoStrip(props: { uris: string[]; size?: number; label?: string; testID?: string }) {
  const [open, setOpen] = useState<number | null>(null);
  const [broken, markBroken] = useBrokenPhotos();
  const uris = props.uris.filter((u) => !broken.has(u));
  if (!uris.length) return null;
  const size = props.size ?? 72;
  const label = props.label ?? 'Photo';
  return (
    <View style={styles.strip} testID={props.testID}>
      {uris.map((u, i) => (
        <TouchableRipple key={u} accessibilityRole="imagebutton" accessibilityLabel={`${label} ${i + 1} of ${uris.length}, open`} onPress={() => setOpen(i)} borderless style={{ borderRadius: radius.sm }}>
          <PhotoImage uri={u} label={label} style={[styles.thumb, { width: size, height: size }]} onError={() => markBroken(u)} />
        </TouchableRipple>
      ))}
      {open !== null ? <PhotoViewer uris={uris} start={open} onClose={() => setOpen(null)} /> : null}
    </View>
  );
}

/** Full-screen photos with previous / next. */
export function PhotoViewer(props: { uris: string[]; start: number; onClose: () => void; captions?: string[] }) {
  const [i, setI] = useState(props.start);
  const many = props.uris.length > 1;
  return (
    <Modal visible transparent={false} animationType="fade" onRequestClose={props.onClose}>
      <View style={styles.viewer} testID="photo-viewer">
        <PhotoImage uri={props.uris[i]} label={`Photo ${i + 1} of ${props.uris.length}`} style={styles.full} contain />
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
  thumb: { borderRadius: radius.sm, backgroundColor: '#E5E7E1' },
  missing: { backgroundColor: '#E5E7E1' },
  viewer: { flex: 1, backgroundColor: '#000', justifyContent: 'center' },
  full: { width: '100%', height: '80%' },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12 },
  count: { color: '#fff', fontSize: 16 },
  caption: { color: '#fff', fontSize: 15, paddingHorizontal: 16, paddingTop: 8, textAlign: 'center' },
  close: { position: 'absolute', top: 40, right: 8 },
});
