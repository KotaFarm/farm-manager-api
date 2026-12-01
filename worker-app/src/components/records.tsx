import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Image, Pressable, RefreshControl, StyleSheet, Text, TextInput, View, type KeyboardTypeOptions } from 'react-native';
import { todayISO } from '../lib/draft';
import { auditLine, formatDate, shiftDate, sinceLabel } from '../lib/records/format';
import { TOUCH, ownerColors as c, radius } from './theme';
import type { IconName } from './ui';

/** Building blocks shared by the owner record screens (Sales, Plantings, Trees). */

/** Sync status: all saved / waiting for signal / sending / refused. Tap to send now. */
export function SyncBar(props: {
  syncing: boolean;
  waiting: number;
  refused: number;
  online: boolean;
  syncedAt: string | null;
  onPress: () => void;
}) {
  let icon: IconName = 'check-circle';
  let tone = styles.syncOk;
  let text: string;
  if (props.syncing) {
    icon = 'sync';
    text = props.waiting ? `Sending ${props.waiting} change${props.waiting === 1 ? '' : 's'}… · भेज रहे हैं` : 'Updating… · ताज़ा कर रहे हैं';
  } else if (props.waiting && !props.online) {
    icon = 'cloud-off-outline';
    tone = styles.syncWarn;
    text = `${props.waiting} saved on phone · will send when online`;
  } else if (props.waiting) {
    icon = 'cloud-upload-outline';
    tone = styles.syncWarn;
    text = `${props.waiting} waiting to send · tap to send`;
  } else if (!props.online) {
    icon = 'cloud-off-outline';
    tone = styles.syncWarn;
    text = `Offline · showing saved copy${props.syncedAt ? ` (${sinceLabel(props.syncedAt)})` : ''}`;
  } else {
    text = props.syncedAt ? `All saved · updated ${sinceLabel(props.syncedAt)}` : 'Loading… · लोड हो रहा है';
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${text}. Tap to refresh`}
      testID="sync-bar"
      onPress={props.onPress}
      style={[styles.sync, tone]}
    >
      {props.syncing ? <ActivityIndicator size="small" color={c.primary} /> : <MaterialCommunityIcons name={icon} size={18} color={tone === styles.syncOk ? c.primary : c.warnText} />}
      <Text style={[styles.syncText, { color: tone === styles.syncOk ? c.primary : c.warnText }]} numberOfLines={1}>
        {text}
      </Text>
      {props.refused ? <Text style={styles.syncRefused}>{props.refused} not accepted</Text> : null}
    </Pressable>
  );
}

export interface ChipOption {
  value: string;
  en: string;
  hi?: string | null;
  /** Small number after the label, e.g. a count. */
  count?: number;
}

/** One-of chips. With allowClear, tapping the chosen chip clears it. */
export function Chips(props: {
  options: ChipOption[];
  value: string | null;
  onChange: (value: string | null) => void;
  allowClear?: boolean;
  label?: string;
  /** On an indigo card. */
  dark?: boolean;
}) {
  return (
    <View style={styles.chips} accessibilityLabel={props.label}>
      {props.options.map((o) => {
        const on = o.value === props.value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={o.en}
            onPress={() => props.onChange(on && props.allowClear ? null : o.value)}
            style={[styles.chip, on && styles.chipOn, props.dark && (on ? styles.chipDarkOn : styles.chipDark)]}
          >
            <Text style={[styles.chipText, on && styles.chipTextOn, props.dark && !on && styles.chipTextDark]}>
              {o.en}
              {o.hi ? <Text style={styles.chipHi}> {o.hi}</Text> : null}
              {o.count !== undefined ? <Text style={styles.chipHi}> {o.count}</Text> : null}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** How many choices a long list shows before "More". */
export const PICK_LIMIT = 8;

/**
 * Chips for a long list (crops, fields): the usual ones first, the rest
 * behind "More", so the common pick is one tap and the screen stays short.
 */
export function PickChips(props: {
  options: ChipOption[];
  value: string | null;
  onChange: (value: string | null) => void;
  /** Values in the order to offer them (most used first). */
  ranked?: string[];
  allowClear?: boolean;
  label?: string;
}) {
  const [all, setAll] = useState(false);
  const rank = props.ranked ?? [];
  const pos = (v: string) => {
    const i = rank.indexOf(v);
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  const sorted = [...props.options].sort((a, b) => pos(a.value) - pos(b.value));
  const many = props.options.length > PICK_LIMIT + 1;
  let shown = all || !many ? props.options : sorted.slice(0, PICK_LIMIT);
  const chosen = props.options.find((o) => o.value === props.value);
  if (chosen && !shown.includes(chosen)) shown = [chosen, ...shown];
  return (
    <View style={styles.pick}>
      <Chips label={props.label} options={shown} value={props.value} onChange={props.onChange} allowClear={props.allowClear} />
      {many ? (
        <Pressable accessibilityRole="button" accessibilityLabel={all ? 'Fewer' : `More (${props.options.length})`} onPress={() => setAll(!all)} style={styles.more}>
          <MaterialCommunityIcons name={all ? 'chevron-up' : 'chevron-down'} size={20} color={c.primary} />
          <Text style={styles.moreText}>{all ? 'Fewer · कम' : `All ${props.options.length} · सभी`}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** A label (English · Hindi) above a form control. */
export function Field(props: { en: string; hi?: string; children: ReactNode }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>
        {props.en}
        {props.hi ? <Text style={styles.fieldHi}> · {props.hi}</Text> : null}
      </Text>
      {props.children}
    </View>
  );
}

/** A big text box (font 16+ so phone browsers don't zoom). */
export function Input(props: {
  label: string;
  value: string;
  onChangeText: (t: string) => void;
  keyboardType?: KeyboardTypeOptions;
  placeholder?: string;
  prefix?: string;
  suffix?: string;
  big?: boolean;
  multiline?: boolean;
  autoFocus?: boolean;
}) {
  return (
    <View style={[styles.inputRow, props.big && styles.inputRowBig]}>
      {props.prefix ? <Text style={[styles.affix, props.big && styles.affixBig]}>{props.prefix}</Text> : null}
      <TextInput
        accessibilityLabel={props.label}
        value={props.value}
        onChangeText={props.onChangeText}
        keyboardType={props.keyboardType}
        placeholder={props.placeholder}
        placeholderTextColor={c.muted}
        multiline={props.multiline}
        autoFocus={props.autoFocus}
        style={[styles.input, props.big && styles.inputBig, props.multiline && styles.inputMulti]}
      />
      {props.suffix ? <Text style={styles.affix}>{props.suffix}</Text> : null}
    </View>
  );
}

/** Date picker for thumbs: ‹ day › with Today / Yesterday shortcuts. Optional dates can be cleared. */
export function DateField(props: { value: string; onChange: (iso: string) => void; optional?: boolean }) {
  const today = todayISO();
  const yesterday = shiftDate(today, -1);
  const value = props.value;
  return (
    <View style={styles.dateWrap}>
      <View style={styles.dateRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Day before"
          disabled={!value}
          onPress={() => props.onChange(shiftDate(value, -1))}
          style={[styles.dateArrow, !value && styles.dim]}
        >
          <MaterialCommunityIcons name="chevron-left" size={26} color={c.primary} />
        </Pressable>
        <Text testID="date-value" style={styles.dateText}>
          {value ? `${formatDate(value)}${value === today ? ' · Today' : value === yesterday ? ' · Yesterday' : ''}` : 'No date'}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Day after"
          disabled={!value || value >= today}
          onPress={() => props.onChange(shiftDate(value, 1))}
          style={[styles.dateArrow, (!value || value >= today) && styles.dim]}
        >
          <MaterialCommunityIcons name="chevron-right" size={26} color={c.primary} />
        </Pressable>
      </View>
      <Chips
        options={[
          { value: today, en: 'Today', hi: 'आज' },
          { value: yesterday, en: 'Yesterday', hi: 'कल' },
          ...(props.optional ? [{ value: '', en: 'No date' }] : []),
        ]}
        value={value}
        onChange={(v) => props.onChange(v as string)} // never null: no allowClear
      />
    </View>
  );
}

/** Two or three tabs in a pill. */
export function Segmented(props: { options: ChipOption[]; value: string; onChange: (v: string) => void }) {
  return (
    <View style={styles.segment}>
      {props.options.map((o) => {
        const on = o.value === props.value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={o.en}
            onPress={() => props.onChange(o.value)}
            style={[styles.segmentItem, on && styles.segmentOn]}
          >
            <Text style={[styles.segmentText, on && styles.segmentTextOn]}>
              {o.en}
              {o.hi ? ` · ${o.hi}` : ''}
              {o.count !== undefined ? ` (${o.count})` : ''}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A card for one record: tap to open its editor in place. Pending and refused changes show on it. */
export function RecordCard(props: {
  title: string;
  subtitle?: string | null;
  value?: string | null;
  badge?: ReactNode;
  pending?: boolean;
  error?: string | null;
  open?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
  children?: ReactNode;
  testID?: string;
}) {
  return (
    <View testID={props.testID} style={[styles.card, props.pending && styles.cardPending, props.error ? styles.cardError : null, props.open && styles.cardOpen]}>
      <View style={styles.cardHead}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={props.accessibilityLabel ?? props.title}
          accessibilityState={{ expanded: !!props.open }}
          disabled={!props.onPress}
          onPress={props.onPress}
          style={styles.cardTap}
        >
          <View style={styles.cardMain}>
            <Text style={styles.cardTitle} numberOfLines={1}>
              {props.title}
            </Text>
            {props.subtitle ? (
              <Text style={styles.cardSub} numberOfLines={2}>
                {props.subtitle}
              </Text>
            ) : null}
          </View>
          {props.value ? <Text style={styles.cardValue}>{props.value}</Text> : null}
          {props.pending ? (
            <MaterialCommunityIcons accessibilityLabel="Waiting to send" name="cloud-upload-outline" size={18} color={c.warnText} />
          ) : null}
        </Pressable>
        {props.badge}
      </View>
      {props.error ? <Text style={styles.cardErrorText}>Not accepted: {props.error}</Text> : null}
      {props.children}
    </View>
  );
}

/** Coloured label, e.g. a tree's health. */
export function Badge(props: { text: string; fg: string; bg: string }) {
  return <Text style={[styles.badge, { color: props.fg, backgroundColor: props.bg }]}>{props.text}</Text>;
}

/** "Added by … · Edited by …" under an open record. */
export function AuditText(props: { row: Parameters<typeof auditLine>[0] }) {
  return (
    <View style={styles.audit}>
      <MaterialCommunityIcons name="history" size={15} color={c.muted} />
      <Text style={styles.auditText}>{auditLine(props.row)}</Text>
    </View>
  );
}

/** An open record for someone who can't edit: just who added and edited it. */
export function ReadOnly(props: { row: Parameters<typeof auditLine>[0] }) {
  return (
    <View style={recordStyles.editor}>
      <AuditText row={props.row} />
    </View>
  );
}

/** Save / Cancel, and Delete (asks first) for records that can be deleted. */
export function EditorActions(props: { onSave: () => void; onCancel: () => void; onDelete?: () => void; saveLabel?: string }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <View style={styles.actions}>
      <View style={styles.actionRow}>
        <Pressable accessibilityRole="button" accessibilityLabel={props.saveLabel ?? 'Save'} onPress={props.onSave} style={[styles.action, styles.actionPrimary]}>
          <MaterialCommunityIcons name="check" size={20} color={c.onPrimary} />
          <Text style={styles.actionPrimaryText}>{props.saveLabel ?? 'Save · सेव'}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Cancel" onPress={props.onCancel} style={[styles.action, styles.actionSecondary]}>
          <Text style={styles.actionSecondaryText}>Cancel</Text>
        </Pressable>
      </View>
      {props.onDelete ? (
        confirming ? (
          <View style={styles.actionRow}>
            <Pressable accessibilityRole="button" accessibilityLabel="Yes, delete" onPress={props.onDelete} style={[styles.action, styles.actionDanger]}>
              <Text style={styles.actionDangerText}>Yes, delete · हटाएं</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Keep it" onPress={() => setConfirming(false)} style={[styles.action, styles.actionSecondary]}>
              <Text style={styles.actionSecondaryText}>Keep</Text>
            </Pressable>
          </View>
        ) : (
          <Pressable accessibilityRole="button" accessibilityLabel="Delete" onPress={() => setConfirming(true)} style={styles.deleteLink}>
            <MaterialCommunityIcons name="trash-can-outline" size={18} color={c.errorText} />
            <Text style={styles.deleteText}>Delete</Text>
          </Pressable>
        )
      ) : null}
    </View>
  );
}

/** Small photo thumbnails. */
export function Thumbs(props: { urls: string[] }) {
  if (!props.urls.length) return null;
  return (
    <View style={styles.thumbs}>
      {props.urls.map((u) => (
        <Image key={u} source={{ uri: u }} style={styles.thumb} accessibilityLabel="Photo" />
      ))}
    </View>
  );
}

/** A round "+" button with a label, for adding a record. */
export function AddButton(props: { label: string; onPress: () => void; testID?: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={props.label} testID={props.testID} onPress={props.onPress} style={styles.add}>
      <MaterialCommunityIcons name="plus-circle" size={24} color={c.onPrimary} />
      <Text style={styles.addText}>{props.label}</Text>
    </Pressable>
  );
}

/** Search box with a clear button. */
export function SearchBox(props: { value: string; onChangeText: (t: string) => void; placeholder: string }) {
  return (
    <View style={styles.search}>
      <MaterialCommunityIcons name="magnify" size={20} color={c.muted} />
      <TextInput
        accessibilityLabel={props.placeholder}
        value={props.value}
        onChangeText={props.onChangeText}
        placeholder={props.placeholder}
        placeholderTextColor={c.muted}
        autoCapitalize="none"
        style={styles.searchInput}
      />
      {props.value ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => props.onChangeText('')} style={styles.searchClear}>
          <MaterialCommunityIcons name="close-circle" size={20} color={c.muted} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Pull down to fetch a fresh copy. */
export function pullToRefresh(onRefresh: () => void) {
  return <RefreshControl refreshing={false} onRefresh={onRefresh} />;
}

/** Muted note for empty lists and read-only notices. */
export function Muted(props: { children: ReactNode }) {
  return <Text style={styles.muted}>{props.children}</Text>;
}

/** A form hint (why it can't be saved yet). */
export function Hint(props: { text: string | null }) {
  return props.text ? (
    <Text accessibilityRole="alert" style={styles.hint}>
      {props.text}
    </Text>
  ) : null;
}

export const recordStyles = StyleSheet.create({
  body: { padding: 16, gap: 12, paddingBottom: 48 },
  editor: { gap: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: c.border, marginTop: 10 },
  summary: { backgroundColor: c.primary, borderRadius: radius.lg, padding: 16, gap: 8 },
  summaryLabel: { color: c.primaryTint, fontSize: 13, fontWeight: '600' },
  summaryValue: { color: c.onPrimary, fontSize: 30, fontWeight: '800' },
  summaryMeta: { color: c.primaryTint, fontSize: 14 },
  summaryRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  summaryRowLabel: { flex: 1, color: c.onPrimary, fontSize: 14 },
  summaryRowValue: { color: c.onPrimary, fontSize: 14, fontWeight: '700' },
  bar: { height: 6, borderRadius: 3, backgroundColor: c.badgeBg },
  dayHeader: { fontSize: 13, fontWeight: '700', color: c.muted, marginTop: 6, textTransform: 'uppercase', letterSpacing: 0.5 },
  row2: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
});

const styles = StyleSheet.create({
  sync: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: TOUCH, paddingHorizontal: 14, borderRadius: radius.pill },
  syncOk: { backgroundColor: c.primaryTint },
  syncWarn: { backgroundColor: c.warnBg },
  syncText: { flex: 1, fontSize: 14, fontWeight: '600' },
  syncRefused: { fontSize: 12, fontWeight: '800', color: c.errorText },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: TOUCH, paddingHorizontal: 14, borderRadius: 22, borderWidth: 2, borderColor: c.border, backgroundColor: c.surface, justifyContent: 'center' },
  chipOn: { borderColor: c.primary, backgroundColor: c.primaryTint },
  chipText: { fontSize: 15, fontWeight: '600', color: c.text },
  chipTextOn: { color: c.primary },
  chipDark: { backgroundColor: 'transparent', borderColor: 'rgba(255,255,255,0.35)' },
  chipDarkOn: { backgroundColor: c.surface, borderColor: c.surface },
  chipTextDark: { color: c.onPrimary },
  chipHi: { fontSize: 13, fontWeight: '500', color: c.muted },
  field: { gap: 8 },
  pick: { gap: 4 },
  more: { minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' },
  moreText: { fontSize: 14, fontWeight: '700', color: c.primary },
  fieldLabel: { fontSize: 14, fontWeight: '700', color: c.text },
  fieldHi: { fontWeight: '500', color: c.muted },
  inputRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 2, borderColor: c.border, borderRadius: radius.md, backgroundColor: c.surface, paddingHorizontal: 12, minHeight: 52 },
  inputRowBig: { minHeight: 64 },
  input: { flex: 1, minWidth: 0, outlineWidth: 0, fontSize: 17, color: c.text, paddingVertical: 10 },
  inputBig: { fontSize: 28, fontWeight: '800' },
  inputMulti: { minHeight: 64, textAlignVertical: 'top' },
  affix: { fontSize: 17, fontWeight: '700', color: c.muted, paddingHorizontal: 4 },
  affixBig: { fontSize: 26, color: c.primary },
  dateWrap: { gap: 8 },
  dateRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 2, borderColor: c.border, borderRadius: radius.md, backgroundColor: c.surface },
  dateArrow: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
  dateText: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '700', color: c.text },
  dim: { opacity: 0.3 },
  segment: { flexDirection: 'row', backgroundColor: c.primaryTint, borderRadius: radius.pill, padding: 4, gap: 4 },
  segmentItem: { flex: 1, minHeight: TOUCH, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  segmentOn: { backgroundColor: c.surface, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segmentText: { fontSize: 15, fontWeight: '700', color: c.muted },
  segmentTextOn: { color: c.primary },
  card: { backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, paddingHorizontal: 14, paddingVertical: 4 },
  cardPending: { borderLeftWidth: 4, borderLeftColor: c.badgeBg },
  cardError: { borderColor: c.errorText },
  cardOpen: { borderColor: c.primary, borderWidth: 2, paddingBottom: 14 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardTap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 60, paddingVertical: 8 },
  cardMain: { flex: 1, gap: 2 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: c.text },
  cardSub: { fontSize: 13, color: c.muted },
  cardValue: { fontSize: 17, fontWeight: '800', color: c.primary },
  cardErrorText: { fontSize: 13, color: c.errorText, paddingBottom: 8 },
  badge: { fontSize: 12, fontWeight: '800', paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, overflow: 'hidden' },
  audit: { flexDirection: 'row', gap: 6, alignItems: 'flex-start' },
  auditText: { flex: 1, fontSize: 12.5, color: c.muted },
  actions: { gap: 8 },
  actionRow: { flexDirection: 'row', gap: 10 },
  action: { flex: 1, minHeight: 52, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 },
  actionPrimary: { backgroundColor: c.primary, flex: 2 },
  actionPrimaryText: { color: c.onPrimary, fontSize: 16, fontWeight: '800' },
  actionSecondary: { borderWidth: 2, borderColor: c.border, backgroundColor: c.surface },
  actionSecondaryText: { color: c.text, fontSize: 15, fontWeight: '700' },
  actionDanger: { backgroundColor: c.errorText, flex: 2 },
  actionDangerText: { color: c.onPrimary, fontSize: 15, fontWeight: '800' },
  deleteLink: { minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  deleteText: { color: c.errorText, fontSize: 15, fontWeight: '700' },
  thumbs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  thumb: { width: 72, height: 72, borderRadius: radius.sm, backgroundColor: c.ground },
  add: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 56, borderRadius: radius.lg, backgroundColor: c.primary },
  addText: { color: c.onPrimary, fontSize: 17, fontWeight: '800' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 2, borderColor: c.border, borderRadius: radius.pill, backgroundColor: c.surface, paddingLeft: 14, minHeight: 50 },
  searchInput: { flex: 1, minWidth: 0, outlineWidth: 0, fontSize: 16, color: c.text, paddingVertical: 8 },
  searchClear: { width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' },
  muted: { fontSize: 14, color: c.muted },
  hint: { fontSize: 14, fontWeight: '700', color: c.errorText },
});
