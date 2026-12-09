import { createElement } from 'react';
import { StyleSheet, View } from 'react-native';
import { useShownUri } from '../lib/photoFiles';

/**
 * A video in the full-screen viewer (web app): the browser's own player,
 * for a sent video (our signed link) and one still waiting in the browser
 * (`idb:` → a short-lived blob: link).
 */
export function VideoPlayer(props: { uri: string; label: string }) {
  const shown = useShownUri(props.uri);
  return (
    <View style={styles.wrap} testID="video-player">
      {shown
        ? createElement('video', {
            src: shown,
            controls: true,
            autoPlay: true,
            playsInline: true,
            'aria-label': props.label,
            style: { width: '100%', height: '100%', backgroundColor: '#000', objectFit: 'contain' },
          })
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
});
