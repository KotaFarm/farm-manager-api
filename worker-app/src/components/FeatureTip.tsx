import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { Icon, Text } from 'react-native-paper';
import { useFeatureTip, type FeatureNews } from '../lib/whatsNew';
import { MAX_WIDTH, radius, usePalette } from './theme';
import { Button, Tap } from './ui';

/**
 * A new key feature, told in context (rules in `src/lib/whatsNew.ts`): a
 * small tip card placed next to the new control, or for a `big` launch a
 * short bottom sheet over the screen. Shows once, dismissible.
 */
export function FeatureTip(props: { id: string; items?: FeatureNews[] }) {
  const tip = useFeatureTip(props.id, props.items);
  const p = usePalette();
  if (!tip) return null;
  const { item, dismiss } = tip;

  const card = (
    <View style={[styles.card, { backgroundColor: p.primaryTint, borderColor: p.primary }]} testID={`tip-${item.id}`} accessibilityLiveRegion="polite">
      <Icon source={item.icon} size={24} color={p.primary} />
      <View style={styles.words}>
        <Text style={[styles.title, { color: p.primaryDark }]}>{item.title}</Text>
        <Text style={[styles.body, { color: p.text }]}>{item.body}</Text>
      </View>
      <Tap accessibilityRole="button" accessibilityLabel="Close tip" onPress={dismiss} style={styles.close}>
        <Icon source="close" size={20} color={p.muted} />
      </Tap>
    </View>
  );

  if (!item.big) return card;
  return (
    <Modal visible transparent animationType="slide" onRequestClose={dismiss}>
      <Pressable style={styles.scrim} onPress={dismiss} accessibilityLabel="Close tip">
        <Pressable style={[styles.sheet, { backgroundColor: p.surface }]} testID={`sheet-${item.id}`}>
          <View style={[styles.iconCircle, { backgroundColor: p.primaryTint }]}>
            <Icon source={item.icon} size={40} color={p.primary} />
          </View>
          <Text accessibilityRole="header" style={[styles.sheetTitle, { color: p.text }]}>
            {item.title}
          </Text>
          <Text style={[styles.sheetBody, { color: p.muted }]}>{item.body}</Text>
          <Button label="Got it" icon="check" onPress={dismiss} />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderWidth: 1, borderRadius: radius.lg, padding: 12, paddingRight: 4 },
  words: { flex: 1, gap: 2 },
  title: { fontSize: 15, fontWeight: '700' },
  body: { fontSize: 14, lineHeight: 20 },
  close: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: -10 },
  scrim: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: { width: '100%', maxWidth: MAX_WIDTH, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: 24, paddingBottom: 32, gap: 12, alignItems: 'center' },
  iconCircle: { width: 72, height: 72, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  sheetTitle: { fontSize: 20, fontWeight: '700', textAlign: 'center' },
  sheetBody: { fontSize: 16, lineHeight: 23, textAlign: 'center', marginBottom: 8 },
});
