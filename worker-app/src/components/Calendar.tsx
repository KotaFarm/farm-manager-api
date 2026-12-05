import { useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { IconButton, Text, TouchableRipple } from 'react-native-paper';
import { TOUCH, ownerColors as c, radius } from './theme';

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "2026-12" → the days of that month as ISO dates, with nulls before the 1st so Monday is the first column. */
export function monthGrid(month: string): (string | null)[] {
  const [y, m] = month.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7; // Sunday 0 → 6, Monday 1 → 0
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= days; d++) cells.push(`${month}-${String(d).padStart(2, '0')}`);
  return cells;
}

/** "2026-12" plus or minus months. */
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}

/**
 * A month calendar in a sheet (owner screens): tap a day to pick it. Days
 * after `max` (today) can't be picked, so nothing is ever dated ahead.
 * Plain React Native, no native module, so it works on the web, in Expo Go
 * and through over-the-air updates.
 */
export function CalendarSheet(props: { visible: boolean; value: string; max: string; onPick: (iso: string) => void; onClose: () => void }) {
  return (
    <Modal visible={props.visible} transparent animationType="fade" onRequestClose={props.onClose}>
      {/* Drawn only while open, so each opening starts on the picked day's month. */}
      {props.visible ? <Month value={props.value} max={props.max} onPick={props.onPick} onClose={props.onClose} /> : null}
    </Modal>
  );
}

function Month(props: { value: string; max: string; onPick: (iso: string) => void; onClose: () => void }) {
  const [month, setMonth] = useState((props.value || props.max).slice(0, 7));
  const [y, m] = month.split('-').map(Number);
  const cells = monthGrid(month);
  const lastMonth = props.max.slice(0, 7);

  return (
    <>
      <TouchableRipple accessibilityRole="button" accessibilityLabel="Close calendar" onPress={props.onClose} style={styles.outside}>
        <View />
      </TouchableRipple>
      <View style={styles.center} pointerEvents="box-none">
        <View style={styles.card} testID="calendar">
          <View style={styles.head}>
            <IconButton accessibilityLabel="Month before" icon="chevron-left" size={26} iconColor={c.primary} onPress={() => setMonth(shiftMonth(month, -1))} />
            <Text style={styles.month} accessibilityRole="header">{`${MONTHS[m - 1]} ${y}`}</Text>
            <IconButton
              accessibilityLabel="Month after"
              icon="chevron-right"
              size={26}
              iconColor={c.primary}
              disabled={month >= lastMonth}
              onPress={() => setMonth(shiftMonth(month, 1))}
            />
          </View>
          <View style={styles.grid}>
            {WEEKDAYS.map((w) => (
              <Text key={w} style={[styles.cell, styles.weekday]}>
                {w}
              </Text>
            ))}
            {cells.map((iso, i) =>
              iso ? (
                <Day key={iso} iso={iso} on={iso === props.value} today={iso === props.max} disabled={iso > props.max} onPick={props.onPick} />
              ) : (
                <View key={`gap${i}`} style={styles.cell} />
              ),
            )}
          </View>
        </View>
      </View>
    </>
  );
}

function Day(props: { iso: string; on: boolean; today: boolean; disabled: boolean; onPick: (iso: string) => void }) {
  return (
    <TouchableRipple
      accessibilityRole="button"
      accessibilityLabel={props.iso}
      accessibilityState={{ selected: props.on, disabled: props.disabled }}
      disabled={props.disabled}
      onPress={() => props.onPick(props.iso)}
      borderless
      style={[styles.cell, styles.day, props.today && styles.today, props.on && styles.on]}
    >
      <Text style={[styles.dayText, props.disabled && styles.disabled, props.on && styles.onText]}>{Number(props.iso.slice(8))}</Text>
    </TouchableRipple>
  );
}

const styles = StyleSheet.create({
  outside: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.4)' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16 },
  card: { width: '100%', maxWidth: 380, backgroundColor: c.surface, borderRadius: radius.lg, padding: 12 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  month: { fontSize: 18, fontWeight: '700', color: c.text },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, minHeight: TOUCH, alignItems: 'center', justifyContent: 'center' },
  weekday: { minHeight: 28, textAlign: 'center', fontSize: 12, fontWeight: '700', color: c.muted, lineHeight: 28 },
  day: { borderRadius: radius.pill },
  today: { borderWidth: 2, borderColor: c.primary },
  on: { backgroundColor: c.primary },
  dayText: { fontSize: 16, fontWeight: '600', color: c.text },
  onText: { color: c.onPrimary },
  disabled: { color: c.border },
});
