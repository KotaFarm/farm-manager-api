import * as WebBrowser from 'expo-web-browser';
import { StyleSheet, View } from 'react-native';
import { Icon, Text, TouchableRipple } from 'react-native-paper';

/**
 * A video in the full-screen viewer (phones). Playing one inside the app
 * needs a native video module, so a new store build: until then "Play"
 * opens the video in the phone's in-app browser, which plays it from our
 * signed link (`/v1/photos?p=…`, a redirect to the file). A video still
 * waiting on the phone plays once it has been sent.
 */
export function VideoPlayer(props: { uri: string; label: string }) {
  const sent = /^https?:/.test(props.uri);
  return (
    <View style={styles.wrap} testID="video-player">
      {sent ? (
        <TouchableRipple accessibilityRole="button" accessibilityLabel={`Play ${props.label.toLowerCase()}`} onPress={() => void WebBrowser.openBrowserAsync(props.uri)} borderless testID="play-video">
          <View style={styles.play}>
            <Icon source="play-circle" size={88} color="#fff" />
            <Text style={styles.text}>Play video</Text>
          </View>
        </TouchableRipple>
      ) : (
        <View style={styles.play}>
          <Icon source="video" size={64} color="#fff" />
          <Text style={styles.text}>This video plays once it has been sent.</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  play: { alignItems: 'center', gap: 10, padding: 16 },
  text: { color: '#fff', fontSize: 17, fontWeight: '700', textAlign: 'center' },
});
