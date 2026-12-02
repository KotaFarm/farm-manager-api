import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { GRADES, parseKg } from '../lib/harvest';
import { bi, biParts } from '../lib/lang';
import type { Grade, HarvestFix } from '../lib/types';
import type { DayItem } from '../lib/workerDay';
import { EditSheet } from './records';
import { TOUCH, colors, radius } from './theme';
import { Banner, Button, Heading, Tap, TextField } from './ui';

/**
 * Fix one of today's entries from the worker home. A sent harvest: change
 * kg, grade or note, or delete it. A work entry (sent or waiting): delete it
 * and add it again, so hours, people and field all go through the usual steps.
 */
export function FixSheet(props: {
  item: DayItem | null;
  onClose: () => void;
  onFixHarvest: (item: DayItem, fix: HarvestFix) => void;
  onDelete: (item: DayItem, addAgain: boolean) => void;
}) {
  const { item } = props;
  return (
    <EditSheet visible={!!item} title={item ? item.title : ''} onClose={props.onClose}>
      {item ? <FixBody key={item.key} {...props} item={item} /> : null}
    </EditSheet>
  );
}

function FixBody(props: { item: DayItem; onFixHarvest: (item: DayItem, fix: HarvestFix) => void; onDelete: (item: DayItem, addAgain: boolean) => void }) {
  const { item } = props;
  const h = item.kind === 'harvest' && item.id ? item.harvest : undefined;
  const [kgText, setKgText] = useState(h ? String(h.weightKg) : '');
  const [grade, setGrade] = useState<Grade | null>(h?.quality ?? null);
  const [note, setNote] = useState(h?.notes ?? '');
  const [hint, setHint] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  function save() {
    const kg = parseKg(kgText);
    if (!kg) return setHint(bi('Enter the weight', 'वज़न डालें'));
    props.onFixHarvest(item, { weightKg: kg, quality: grade, notes: note.trim() || null });
  }

  return (
    <View style={styles.body}>
      <Text style={styles.summary}>
        {item.amount}
        {item.details.length ? ` · ${item.details.join(' · ')}` : ''}
      </Text>
      {h ? (
        <>
          <TextField label={bi('Weight (kg)', 'वज़न (किलो)')} accessibilityLabel="Weight in kg" keyboardType="decimal-pad" big value={kgText} onChangeText={setKgText} />
          <Heading en="Grade" hi="गुणवत्ता" />
          <View style={styles.row}>
            {GRADES.map((g) => {
              const on = g.value === grade;
              return (
                <Tap
                  key={g.value}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`Grade ${g.en}`}
                  onPress={() => setGrade(on ? null : g.value)}
                  style={[styles.option, on && styles.optionOn]}
                >
                  <Text style={[styles.optionText, on && styles.optionTextOn]}>{biParts(g.en, g.hi).main}</Text>
                </Tap>
              );
            })}
          </View>
          <TextField label={bi('Note', 'टिप्पणी')} accessibilityLabel="Note" value={note} onChangeText={setNote} />
          {hint ? <Banner tone="warn">{hint}</Banner> : null}
          <Button label={bi('Save', 'सेव करें')} icon="check" onPress={save} testID="fix-save" />
        </>
      ) : item.kind === 'work' ? (
        <>
          <Text style={styles.help}>{bi('Wrong hours, people or field? Delete it and add it again.', 'घंटे, लोग या खेत गलत? हटाकर फिर से जोड़ें।')}</Text>
          <Button label={bi('Delete and add again', 'हटाकर फिर जोड़ें')} icon="sync" onPress={() => props.onDelete(item, true)} testID="fix-readd" />
        </>
      ) : null}
      {confirming ? (
        <View style={styles.confirm}>
          <Text style={styles.help}>{bi('Delete this entry?', 'यह एंट्री हटाएँ?')}</Text>
          <Button label={bi('Yes, delete', 'हाँ, हटाएँ')} onPress={() => props.onDelete(item, false)} testID="fix-delete-yes" />
          <Button label={bi('Keep it', 'रहने दें')} variant="secondary" onPress={() => setConfirming(false)} />
        </View>
      ) : (
        <Button label={bi('Delete', 'हटाएँ')} icon="trash-can-outline" variant="secondary" onPress={() => setConfirming(true)} testID="fix-delete" />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: 12 },
  summary: { fontSize: 16, fontWeight: '700', color: colors.text },
  help: { fontSize: 14, color: colors.muted },
  row: { flexDirection: 'row', gap: 8 },
  option: {
    flex: 1,
    minHeight: TOUCH,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionOn: { borderColor: colors.primary, backgroundColor: colors.primaryTint },
  optionText: { fontSize: 15, fontWeight: '600', color: colors.text },
  optionTextOn: { color: colors.primary },
  confirm: { gap: 8 },
});
