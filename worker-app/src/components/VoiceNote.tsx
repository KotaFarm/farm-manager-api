import {
  AudioQuality,
  IOSOutputFormat,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
  type RecordingOptions,
} from 'expo-audio';
import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Icon, Text } from 'react-native-paper';
import { VOICE_MAX_SECONDS, keepVoice } from '../lib/device';
import { forgetPhoto } from '../lib/photoFiles';
import type { PendingPhoto } from '../lib/outbox';
import { stopSpeaking } from '../lib/speak';
import { radius, usePalette } from './theme';
import { VoicePlayer, clock, useWords } from './VoicePlayer';
import { Banner, Tap } from './ui';

/**
 * Voice notes (Gagan, Dec 2026): workers who can't type say what they want
 * to tell the owner, up to `VOICE_MAX_SECONDS` (30 s). Mono AAC at 32 kbps
 * is about 120 KB for 30 s (the farm's storage is Supabase's free plan);
 * Chrome records Opus in WebM at the same rate.
 */
export const VOICE_RECORDING: RecordingOptions = {
  extension: '.m4a',
  sampleRate: 22050,
  numberOfChannels: 1,
  bitRate: 32000,
  android: { outputFormat: 'mpeg4', audioEncoder: 'aac' },
  ios: { outputFormat: IOSOutputFormat.MPEG4AAC, audioQuality: AudioQuality.LOW },
  web: { mimeType: 'audio/webm', bitsPerSecond: 32000 },
};

/**
 * 🎤 "Speak a note" on worker forms (Add work, Add harvest, Photo update):
 * tap, speak, tap ■ (or it stops at 30 s). The note can be played back or
 * deleted before saving; it rides with the entry like a photo.
 */
export function VoiceNoteAdd(props: { note: PendingPhoto | null; onChange: (note: PendingPhoto | null) => void }) {
  const t = useWords();
  const p = usePalette();
  const recorder = useAudioRecorder(VOICE_RECORDING);
  const state = useAudioRecorderState(recorder, 250);
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const stopping = useRef(false);
  // Stops by itself at 30 s.
  const limit = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => clearTimeout(limit.current ?? undefined), []);

  async function start() {
    setProblem(null);
    stopSpeaking();
    const { granted } = await requestRecordingPermissionsAsync();
    if (!granted) {
      setProblem(t('The microphone is off for this app. Allow it in the phone settings.', 'इस ऐप के लिए माइक बंद है। फ़ोन की सेटिंग में चालू करें।'));
      return;
    }
    try {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      stopping.current = false;
      recorder.record();
      setLive(true);
      limit.current = setTimeout(() => void stop(), VOICE_MAX_SECONDS * 1000);
    } catch {
      setProblem(t('Could not start recording. Try again.', 'रिकॉर्डिंग शुरू नहीं हुई। फिर से कोशिश करें।'));
    }
  }

  async function stop() {
    if (stopping.current) return;
    stopping.current = true;
    clearTimeout(limit.current as ReturnType<typeof setTimeout>);
    setBusy(true);
    setLive(false);
    try {
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      const uri = recorder.uri;
      if (uri) {
        // The browser picks the format (Chrome WebM, Safari MPEG-4); phones record .m4a.
        const type = Platform.OS === 'web' ? (await (await fetch(uri)).blob()).type : undefined;
        props.onChange(await keepVoice(uri, type));
      }
    } catch {
      setProblem(t('Could not save the recording. Try again.', 'रिकॉर्डिंग सेव नहीं हुई। फिर से कोशिश करें।'));
    }
    setBusy(false);
  }

  const ms = Math.min(state.durationMillis, VOICE_MAX_SECONDS * 1000);
  const recording = live;

  async function remove() {
    const note = props.note as PendingPhoto;
    props.onChange(null);
    await forgetPhoto(note.uri);
  }

  if (props.note) {
    return (
      <View style={styles.wrap}>
        <View style={[styles.noteRow, { backgroundColor: p.primaryTint, borderColor: p.primary }]}>
          <VoicePlayer uri={props.note.uri} />
          <Tap accessibilityRole="button" accessibilityLabel={t('Delete voice note', 'आवाज़ नोट हटाएँ')} onPress={() => void remove()} style={styles.square} testID="voice-delete">
            <Icon source="delete-outline" size={24} color={p.muted} />
          </Tap>
        </View>
      </View>
    );
  }

  if (recording || busy) {
    return (
      <View style={[styles.recording, { borderRadius: radius.lg }]} testID="voice-recording">
        <Text style={styles.recTitle}>● {t('Recording', 'रिकॉर्ड हो रहा है')}</Text>
        <Text style={styles.recClock}>
          {clock(ms)} / {clock(VOICE_MAX_SECONDS * 1000)}
        </Text>
        <Tap accessibilityRole="button" accessibilityLabel={t('Stop recording', 'रिकॉर्डिंग रोकें')} onPress={() => void stop()} style={styles.stop} testID="voice-stop">
          <Icon source="stop" size={40} color="#C62828" />
        </Tap>
        <Text style={styles.recHint}>{t('Tap to stop', 'रोकने के लिए दबाएँ')}</Text>
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      <Tap
        accessibilityRole="button"
        accessibilityLabel={t('Speak a note', 'बोलकर बताएँ')}
        onPress={() => void start()}
        style={[styles.mic, { borderColor: p.primary, backgroundColor: p.surface }]}
        testID="voice-record"
      >
        <View style={styles.micInner}>
          <Icon source="microphone" size={24} color={p.primary} />
          <Text style={[styles.micText, { color: p.primary }]}>{t('Speak a note', 'बोलकर बताएँ')}</Text>
        </View>
      </Tap>
      {problem ? <Banner tone="warn">{problem}</Banner> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  mic: { borderWidth: 2, borderRadius: 14, minHeight: 52, justifyContent: 'center' },
  micInner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 10 },
  micText: { fontSize: 17, fontWeight: '800' },
  recording: { backgroundColor: '#C62828', padding: 14, alignItems: 'center', gap: 6 },
  recTitle: { color: '#fff', fontSize: 17, fontWeight: '800' },
  recClock: { color: '#fff', fontSize: 26, fontWeight: '800' },
  recHint: { color: '#fff', fontSize: 14 },
  stop: { width: 72, height: 72, borderRadius: 36, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  noteRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 2, borderRadius: 14, paddingLeft: 8 },
  square: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
});
