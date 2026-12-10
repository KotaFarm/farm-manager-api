import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { IconButton } from 'react-native-paper';
import { say, stopSpeaking, useCanSpeak } from '../lib/speak';

/**
 * 🔊: reads `text` aloud in Hindi (`src/lib/speak.ts`); a second tap stops
 * it. Draws nothing on a phone with no Hindi voice or set to English.
 * `big` is the header's (reads the whole screen), small sits beside a
 * question.
 */
export function SpeakButton(props: { text: string; color: string; big?: boolean; label?: string }) {
  const can = useCanSpeak();
  const [speaking, setSpeaking] = useState(false);
  // Leaving the screen stops the voice.
  useEffect(() => () => stopSpeaking(), []);
  if (!can) return null;
  function press() {
    if (speaking) {
      stopSpeaking();
      setSpeaking(false);
      return;
    }
    setSpeaking(true);
    say(props.text, () => setSpeaking(false));
  }
  return (
    <IconButton
      icon={speaking ? 'stop-circle-outline' : 'volume-high'}
      iconColor={props.color}
      size={props.big ? 26 : 18}
      accessibilityLabel={speaking ? 'Stop reading · रोकें' : (props.label ?? 'Read aloud · सुनें')}
      testID={props.big ? 'speak-screen' : 'speak'}
      onPress={press}
      style={props.big ? styles.big : styles.small}
    />
  );
}

const styles = StyleSheet.create({
  big: { margin: 0, width: 44, height: 44 },
  small: { marginVertical: -8, marginHorizontal: -2, width: 44, height: 44 },
});
