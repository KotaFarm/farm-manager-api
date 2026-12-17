import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { Icon, Text } from 'react-native-paper';
import { useFeatureTip, type FeatureNews } from '../lib/whatsNew';
import { MAX_WIDTH, radius, usePalette } from './theme';
import { Button, Tap } from './ui';

/**
 * A new key feature, told in context (rules in `src/lib/whatsNew.ts`): a
 * one-line tip placed next to the new control (Gagan, Dec 2026: the 4-5 line
 * cards took too much room), its title only; a tap on it shows the rest. A
 * `big` launch is a short bottom sheet over the screen. Shows once,
 * dismissible.
 */
export function FeatureTip(props: { id: string; items?: FeatureNews[] }) {
  const tip = useFeatureTip(props.id, props.items);
  const p = usePalette();
  const [open, setOpen] = useState(false);
  if (!tip) return null;
  const { item, dismiss } = tip;

  const card = (
    <View style={[styles.card, { backgroundColor: p.primaryTint }]} testID={`tip-${item.id}`} accessibilityLiveRegion="polite">
      <Tap
        accessibilityRole="button"
        accessibilityLabel={open ? item.title : `${item.title}. Tap to read more`}
        accessibilityState={{ expanded: open }}
        testID={`tip-more-${item.id}`}
        onPress={() => setOpen((o) => !o)}
        style={styles.words}
      >
        <View style={styles.line}>
          <Icon source={item.icon} size={18} color={p.primary} />
          <Text style={[styles.title, { color: p.primaryDark }]} numberOfLines={open ? undefined : 1}>
            {item.title}
          </Text>
          <Icon source={open ? 'chevron-up' : 'chevron-down'} size={18} color={p.primary} />
        </View>
        {open ? <Text style={[styles.body, { color: p.text }]}>{item.body}</Text> : null}
      </Tap>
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
  card: { flexDirection: 'row', alignItems: 'flex-start', gap: 4, borderRadius: radius.md, paddingLeft: 12 },
  words: { flex: 1, gap: 4, paddingVertical: 12 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flexShrink: 1, fontSize: 14, fontWeight: '700' },
  body: { fontSize: 14, lineHeight: 20, paddingLeft: 26 },
  close: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  scrim: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: { width: '100%', maxWidth: MAX_WIDTH, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: 24, paddingBottom: 32, gap: 12, alignItems: 'center' },
  iconCircle: { width: 72, height: 72, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  sheetTitle: { fontSize: 20, fontWeight: '700', textAlign: 'center' },
  sheetBody: { fontSize: 16, lineHeight: 23, textAlign: 'center', marginBottom: 8 },
});
