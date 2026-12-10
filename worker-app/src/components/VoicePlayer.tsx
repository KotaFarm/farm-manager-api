import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { StyleSheet, View } from 'react-native';
import { Icon, Text, TouchableRipple } from 'react-native-paper';
import { bi, useLang } from '../lib/lang';
import { useShownUri } from '../lib/photoFiles';
import { stopSpeaking } from '../lib/speak';
import { useMode, usePalette } from './theme';

/** Worker screens read English · Hindi; owner screens English only. */
export function useWords(): (en: string, hi: string) => string {
  useLang();
  const owner = useMode() === 'owner';
  return (en, hi) => (owner ? en : bi(en, hi));
}

/** "0:09". */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * ▶ a voice note: one still on the phone (`idb:` on the web is resolved
 * first) or a sent one (our signed `/v1/photos` link, which redirects to
 * the file). Shows how far it has played.
 */
export function VoicePlayer(props: { uri: string }) {
  const t = useWords();
  const p = usePalette();
  const shown = useShownUri(props.uri);
  const player = useAudioPlayer(shown ? { uri: shown } : null);
  const status = useAudioPlayerStatus(player);
  const length = Number.isFinite(status.duration) && status.duration > 0 ? status.duration : 0;

  async function press() {
    if (status.playing) {
      player.pause();
      return;
    }
    stopSpeaking();
    await setAudioModeAsync({ playsInSilentMode: true });
    if (status.didJustFinish || (length > 0 && status.currentTime >= length)) await player.seekTo(0);
    player.play();
  }

  return (
    <View style={styles.player} testID="voice-note">
      <TouchableRipple
        accessibilityRole="button"
        accessibilityLabel={status.playing ? t('Pause voice note', 'आवाज़ नोट रोकें') : t('Play voice note', 'आवाज़ नोट सुनें')}
        onPress={() => void press()}
        style={[styles.play, { backgroundColor: p.primary }]}
        disabled={!shown}
        borderless
      >
        <Icon source={status.playing ? 'pause' : 'play'} size={24} color={p.onPrimary} />
      </TouchableRipple>
      <Icon source="microphone" size={18} color={p.muted} />
      <Text style={[styles.time, { color: p.text }]}>
        {t('Voice note', 'आवाज़ नोट')} · {clock(status.currentTime * 1000)}
        {length ? ` / ${clock(length * 1000)}` : ''}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  player: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52 },
  play: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  time: { flex: 1, fontSize: 14, fontWeight: '600' },
});
