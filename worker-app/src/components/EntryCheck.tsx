import { Modal, StyleSheet, View } from 'react-native';
import { Surface, Text } from 'react-native-paper';
import { KG_KEYS, type KgKey } from '../lib/harvest';
import { bi, useLang } from '../lib/lang';
import { TOUCH, radius, useMode, usePalette } from './theme';
import { Banner, Button, Tap } from './ui';

/** One line of the picture check: a big picture and a short text. */
export interface CheckRow {
  emoji: string;
  text: string;
}

/**
 * "Is this right?" with a picture per line, shown before saving an entry
 * that looks unusual (or every entry when `CHECK_EVERY_SAVE`). Yes saves;
 * Change goes back to the form with everything kept.
 */
export function EntryCheck(props: { rows: CheckRow[] | null; warning?: string | null; onYes: () => void; onChange: () => void }) {
  useLang();
  const p = usePalette();
  const owner = useMode() === 'owner';
  const t = (en: string, hi: string) => (owner ? en : bi(en, hi));
  return (
    <Modal visible={!!props.rows} transparent animationType="fade" onRequestClose={props.onChange}>
      <View style={styles.backdrop}>
        <Surface elevation={4} style={[styles.card, { backgroundColor: p.surface }]} testID="entry-check">
          <Text style={[styles.title, { color: p.text }]}>{t('Is this right?', 'क्या यह सही है?')}</Text>
          {(props.rows ?? []).map((r) => (
            <View key={r.text} style={[styles.row, { backgroundColor: p.ground }]}>
              <Text style={styles.emoji}>{r.emoji}</Text>
              <Text style={[styles.rowText, { color: p.text }]}>{r.text}</Text>
            </View>
          ))}
          {props.warning ? <Banner tone="warn">{props.warning}</Banner> : null}
          <View style={styles.buttons}>
            <Button label={t('Yes, save', 'हाँ, सेव करें')} icon="check" onPress={props.onYes} testID="check-yes" />
            <Button label={t('Change', 'बदलें')} icon="pencil" variant="secondary" onPress={props.onChange} testID="check-change" />
          </View>
        </Surface>
      </View>
    </Modal>
  );
}

/**
 * Big on-screen number pad for kilograms (no phone keyboard to open or
 * hide; like the PIN pad). `pressKg` decides what each key does.
 */
export function KgPad(props: { onKey: (key: KgKey) => void }) {
  const p = usePalette();
  return (
    <View style={styles.pad}>
      {KG_KEYS.map((k) => (
        <Tap
          key={k}
          accessibilityRole="button"
          accessibilityLabel={k === 'back' ? 'Delete digit' : k === '.' ? 'Point' : k}
          onPress={() => props.onKey(k)}
          style={[styles.key, { backgroundColor: p.surface, borderColor: p.border }]}
        >
          <Text style={[styles.keyText, { color: p.text }]}>{k === 'back' ? '⌫' : k}</Text>
        </Tap>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 16 },
  card: { borderRadius: 20, padding: 16, gap: 10, width: '100%', maxWidth: 520, alignSelf: 'center' },
  title: { fontSize: 20, fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: radius.md, padding: 10 },
  emoji: { fontSize: 30 },
  rowText: { flex: 1, fontSize: 17, fontWeight: '700' },
  buttons: { gap: 10, marginTop: 6 },
  pad: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'space-between' },
  key: { width: '32%', minHeight: TOUCH + 4, borderRadius: radius.sm, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  keyText: { fontSize: 22, fontWeight: '700' },
});
