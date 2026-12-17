import { useCallback, useRef, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Linking, Modal, Platform, RefreshControl, ScrollView, StyleSheet, TextInput as NativeTextInput, View, type KeyboardTypeOptions } from 'react-native';
import { ActivityIndicator, Button, Chip, HelperText, Icon, IconButton, Snackbar, Surface, Text, TextInput, TouchableRipple } from 'react-native-paper';
import { searchNames } from '../lib/cropSuggest';
import { todayISO } from '../lib/draft';
import { auditLine, formatDate, shiftDate, sinceLabel } from '../lib/records/format';
import { CalendarSheet } from './Calendar';
import { PhotoStrip } from './Photos';
import { TOUCH, ownerColors as c, radius } from './theme';
import type { IconName } from './ui';

/** Building blocks shared by the owner record screens (Sales, Plantings, Trees), built on React Native Paper. */

/**
 * Sync notice, shown only when something needs attention: changes
 * waiting for signal, refused changes, or no signal. When all is well the
 * header's SyncDot says so instead. Tap to send now.
 */
export function SyncBar(props: { syncing: boolean; waiting: number; refused: number; online: boolean; syncedAt: string | null; onPress: () => void }) {
  if (!props.waiting && !props.refused && props.online) return null;
  let icon: IconName = 'alert-circle-outline';
  let text = 'Some changes were not accepted. Open them to fix.';
  if (props.syncing && props.waiting) {
    icon = 'sync';
    text = `Sending ${props.waiting} change${props.waiting === 1 ? '' : 's'}…`;
  } else if (props.waiting && !props.online) {
    icon = 'cloud-off-outline';
    text = `${props.waiting} saved on phone · will send when online`;
  } else if (props.waiting) {
    icon = 'cloud-upload-outline';
    text = `${props.waiting} waiting to send · tap to send`;
  } else if (!props.online) {
    icon = 'cloud-off-outline';
    text = `Offline · showing saved copy${props.syncedAt ? ` (${sinceLabel(props.syncedAt)})` : ''}`;
  }
  const fg = c.warnText;
  return (
    <TouchableRipple
      accessibilityRole="button"
      accessibilityLabel={`${text}. Tap to refresh`}
      testID="sync-bar"
      onPress={props.onPress}
      borderless
      style={[styles.sync, styles.syncWarn]}
    >
      <>
        {props.syncing ? <ActivityIndicator size={18} color={fg} /> : <Icon source={icon} size={18} color={fg} />}
        <Text style={[styles.syncText, { color: fg }]} numberOfLines={1}>
          {text}
        </Text>
        {props.refused ? <Text style={styles.syncRefused}>{props.refused} not accepted</Text> : null}
      </>
    </TouchableRipple>
  );
}

/**
 * A calm grey line for a screen that couldn't reach the server: it keeps
 * showing the copy saved on the phone and updates by itself. Tap to try now.
 */
export function OfflineLine(props: { saved: boolean; onPress: () => void }) {
  const text = props.saved ? 'Offline, will update' : 'Offline · will load when there is signal';
  return (
    <TouchableRipple accessibilityRole="button" accessibilityLabel={`${text}. Tap to try now`} testID="offline-line" onPress={props.onPress} borderless style={styles.offline}>
      <>
        <Icon source="cloud-off-outline" size={18} color={c.muted} />
        <Text style={styles.offlineText}>{text}</Text>
      </>
    </TouchableRipple>
  );
}

export interface ChipOption {
  value: string;
  en: string;
  hi?: string | null;
  /** Text on the chip when it differs from `en` (crops: "भिंडी · Okra"); `en` stays the accessibility label. */
  shown?: string;
  /** Small number after the label, e.g. a count. */
  count?: number;
}

/** One-of chips (Paper chips). With allowClear, tapping the chosen chip clears it. */
export function Chips(props: {
  options: ChipOption[];
  value: string | null;
  onChange: (value: string | null) => void;
  allowClear?: boolean;
  label?: string;
  /** One line that scrolls sideways (filters), instead of wrapping. */
  row?: boolean;
}) {
  const chips = props.options.map((o) => {
        const on = o.value === props.value;
        return (
          <Chip
            key={o.value}
            mode="outlined"
            selected={on}
            showSelectedCheck={false}
            hitSlop={{ top: 6, bottom: 6, left: 2, right: 2 }}
            accessibilityLabel={o.en}
            onPress={() => props.onChange(on && props.allowClear ? null : o.value)}
            style={[styles.chip, on && styles.chipOn]}
            textStyle={[styles.chipText, on && styles.chipTextOn]}
            selectedColor={on ? c.primary : c.text}
          >
            {o.shown ?? o.en}
            {o.count !== undefined ? <Text style={styles.chipHi}> {o.count}</Text> : null}
          </Chip>
        );
  });
  if (props.row) {
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityLabel={props.label} contentContainerStyle={styles.chipRow} style={styles.chipRowWrap}>
        {chips}
      </ScrollView>
    );
  }
  return (
    <View style={styles.chips} accessibilityLabel={props.label}>
      {chips}
    </View>
  );
}

/**
 * A form that slides up from the bottom (the usual phone pattern for
 * editing), over the list, which stays where it was. Tap outside or ✕ to close.
 */
/**
 * A sheet from the bottom for one record. Pass `onEdit` while it shows the
 * record read only: a pencil in the header switches to the form (opening a
 * record never starts editing; Gagan, Dec 2026).
 */
export function EditSheet(props: { visible: boolean; title: string; onClose: () => void; onEdit?: () => void; children: ReactNode }) {
  return (
    <Modal visible={props.visible} transparent animationType="slide" onRequestClose={props.onClose}>
      <KeyboardAvoidingView behavior={Platform.select({ ios: 'padding' as const })} style={styles.sheetBackdrop}>
        <TouchableRipple accessibilityRole="button" accessibilityLabel="Close" onPress={props.onClose} style={styles.sheetOutside}>
          <View />
        </TouchableRipple>
        <Surface elevation={4} style={styles.sheet} testID="edit-sheet">
          <View style={styles.sheetHandle} />
          <View style={styles.sheetHead}>
            <Text variant="titleLarge" style={styles.sheetTitle} numberOfLines={1}>
              {props.title}
            </Text>
            {props.onEdit ? <IconButton accessibilityLabel="Edit" icon="pencil" size={24} onPress={props.onEdit} style={styles.sheetClose} testID="sheet-edit" /> : null}
            <IconButton accessibilityLabel="Close form" icon="close" size={24} onPress={props.onClose} style={styles.sheetClose} />
          </View>
          <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
            {props.children}
          </ScrollView>
        </Surface>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** How long "Saved · Undo" stays (ms). */
export const UNDO_MS = 6000;

/**
 * "Saved" for a moment after a change, with Undo when it can be taken back.
 * `notify(text, undo?)` shows it; put `notice` at the end of the screen.
 */
export function useSavedNotice(undoLabel = 'Undo') {
  const [shown, setShown] = useState<{ text: string; undo?: () => void; n: number } | null>(null);
  const count = useRef(0);
  const notify = useCallback((text: string, undo?: () => void) => {
    count.current += 1;
    setShown({ text, undo, n: count.current });
  }, []);
  const close = () => setShown(null);
  const notice = (
    <Snackbar
      key={shown?.n}
      visible={!!shown}
      onDismiss={close}
      duration={UNDO_MS}
      style={styles.snack}
      action={
        shown?.undo
          ? {
              label: undoLabel,
              accessibilityLabel: 'Undo',
              onPress: () => {
                (shown.undo as () => void)();
                close();
              },
            }
          : undefined
      }
    >
      {shown?.text ?? ''}
    </Snackbar>
  );
  return { notify, notice };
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
  /** Offer a search box once the whole list is open (default true). */
  search?: boolean;
}) {
  const [all, setAll] = useState(false);
  const [query, setQuery] = useState('');
  const rank = props.ranked ?? [];
  const pos = (v: string) => {
    const i = rank.indexOf(v);
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  const sorted = [...props.options].sort((a, b) => pos(a.value) - pos(b.value));
  const many = props.options.length > PICK_LIMIT + 1;
  // The whole list of a long one can be searched (usual ones still first).
  const canSearch = all && many && props.search !== false;
  const searching = canSearch && query.trim() !== '';
  let shown = searching ? searchNames(sorted, query, (o) => [o.en, o.hi]) : all || !many ? props.options : sorted.slice(0, PICK_LIMIT);
  const chosen = props.options.find((o) => o.value === props.value);
  if (chosen && !searching && !shown.includes(chosen)) shown = [chosen, ...shown];
  return (
    <View style={styles.pick}>
      {canSearch ? <SearchBox value={query} onChangeText={setQuery} placeholder={`Search ${(props.label ?? '').toLowerCase() || 'list'}`} /> : null}
      {searching && !shown.length ? <Muted>Nothing matches</Muted> : null}
      <Chips label={props.label} options={shown} value={props.value} onChange={props.onChange} allowClear={props.allowClear} />
      {many ? (
        <Button
          mode="text"
          compact
          accessibilityLabel={all ? 'Fewer' : `More (${props.options.length})`}
          icon={all ? 'chevron-up' : 'chevron-down'}
          textColor={c.primary}
          onPress={() => {
            setAll(!all);
            setQuery('');
          }}
          style={styles.more}
          contentStyle={styles.touch}
          labelStyle={styles.moreText}
        >
          {all ? 'Fewer' : `All ${props.options.length}`}
        </Button>
      ) : null}
    </View>
  );
}

/** A label above a form control (owner screens are English only, so `hi` is not shown). */
export function Field(props: { en: string; hi?: string; children: ReactNode }) {
  return (
    <View style={styles.field}>
      <Text variant="labelLarge" style={styles.fieldLabel}>
        {props.en}
      </Text>
      {props.children}
    </View>
  );
}

/** A big text box (Paper outlined input; font 16+ so phone browsers don't zoom). */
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
  const affix = (text: string) => <TextInput.Affix text={text} textStyle={[styles.affix, props.big && styles.affixBig]} />;
  return (
    <TextInput
      mode="outlined"
      accessibilityLabel={props.label}
      value={props.value}
      onChangeText={props.onChangeText}
      keyboardType={props.keyboardType}
      placeholder={props.placeholder}
      placeholderTextColor={c.muted}
      multiline={props.multiline}
      autoFocus={props.autoFocus}
      left={props.prefix ? affix(props.prefix) : undefined}
      right={props.suffix ? affix(props.suffix) : undefined}
      outlineColor={c.border}
      activeOutlineColor={c.primary}
      textColor={c.text}
      outlineStyle={styles.inputOutline}
      style={[styles.input, props.big && styles.inputBig, props.multiline && styles.inputMulti]}
    />
  );
}

/** Date picker for thumbs: ‹ day › (tap the day for a calendar) with Today / Yesterday shortcuts. Optional dates can be cleared. */
export function DateField(props: { value: string; onChange: (iso: string) => void; optional?: boolean }) {
  const today = todayISO();
  const yesterday = shiftDate(today, -1);
  const value = props.value;
  const [calendar, setCalendar] = useState(false);
  return (
    <View style={styles.dateWrap}>
      <Surface elevation={0} style={styles.dateRow}>
        <IconButton
          accessibilityLabel="Day before"
          icon="chevron-left"
          size={26}
          iconColor={c.primary}
          disabled={!value}
          onPress={() => props.onChange(shiftDate(value, -1))}
          style={styles.dateArrow}
        />
        <TouchableRipple accessibilityRole="button" accessibilityLabel="Pick a day" onPress={() => setCalendar(true)} borderless style={styles.dateTap}>
          <View style={styles.dateTapRow}>
            <Icon source="calendar" size={20} color={c.primary} />
            <Text testID="date-value" style={styles.dateText}>
              {value ? `${formatDate(value)}${value === today ? ' · Today' : value === yesterday ? ' · Yesterday' : ''}` : 'No date'}
            </Text>
          </View>
        </TouchableRipple>
        <IconButton
          accessibilityLabel="Day after"
          icon="chevron-right"
          size={26}
          iconColor={c.primary}
          disabled={!value || value >= today}
          onPress={() => props.onChange(shiftDate(value, 1))}
          style={styles.dateArrow}
        />
      </Surface>
      <Chips
        options={[{ value: today, en: 'Today' }, { value: yesterday, en: 'Yesterday' }, ...(props.optional ? [{ value: '', en: 'No date' }] : [])]}
        value={value}
        onChange={(v) => props.onChange(v as string)} // never null: no allowClear
      />
      <CalendarSheet
        visible={calendar}
        value={value}
        max={today}
        onPick={(iso) => {
          setCalendar(false);
          props.onChange(iso);
        }}
        onClose={() => setCalendar(false)}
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
          <TouchableRipple
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={o.en}
            onPress={() => props.onChange(o.value)}
            borderless
            style={[styles.segmentItem, on && styles.segmentOn]}
          >
            <Text style={[styles.segmentText, on && styles.segmentTextOn]}>
              {o.en}
              {o.count !== undefined ? ` (${o.count})` : ''}
            </Text>
          </TouchableRipple>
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
  /** A row inside a `GroupCard` (one card per day or crop): no card of its own, a line between rows. */
  flat?: boolean;
}) {
  const Box = props.flat ? View : Surface;
  return (
    <Box
      testID={props.testID}
      {...(props.flat ? {} : { elevation: props.open ? 2 : 1 })}
      style={[props.flat ? styles.row : styles.card, props.pending && styles.cardPending, props.error ? styles.cardError : null, props.open && styles.cardOpen]}
    >
      <View style={styles.cardHead}>
        <TouchableRipple
          accessibilityRole="button"
          accessibilityLabel={props.accessibilityLabel ?? props.title}
          accessibilityState={{ expanded: !!props.open }}
          disabled={!props.onPress}
          onPress={props.onPress}
          rippleColor={c.primaryTint}
          style={styles.cardTap}
        >
          <>
            <View style={styles.cardMain}>
              <Text variant="titleMedium" style={styles.cardTitle} numberOfLines={1}>
                {props.title}
              </Text>
              {props.subtitle ? (
                <Text variant="bodySmall" style={styles.cardSub} numberOfLines={2}>
                  {props.subtitle}
                </Text>
              ) : null}
            </View>
            {props.value ? <Text style={styles.cardValue}>{props.value}</Text> : null}
            {props.pending ? (
              <View accessible accessibilityLabel="Waiting to send">
                <Icon source="cloud-upload-outline" size={18} color={c.warnText} />
              </View>
            ) : null}
          </>
        </TouchableRipple>
        {props.badge}
      </View>
      {props.error ? <Text style={styles.cardErrorText}>Not accepted: {props.error}</Text> : null}
      {props.children}
    </Box>
  );
}

/**
 * "4 kg · By Ramesh · 1 photo · Tender": the one line under every entry card
 * (harvests, sales, expenses), so they all read the same way. `by` is the
 * view's `enteredByLabel` (null, or the API's "Unknown" for old imported
 * rows, = nobody was recorded, left out).
 */
export function entryLine(e: { details?: (string | null | undefined | false)[]; by?: string | null; photos?: number; note?: string | null }): string | null {
  const parts = [...(e.details ?? []), e.by && e.by !== UNKNOWN_PERSON ? `By ${e.by}` : null, e.photos ? `${e.photos} photo${e.photos === 1 ? '' : 's'}` : null, e.note];
  return parts.filter(Boolean).join(' · ') || null;
}

/** What the API calls an entry nobody was recorded for (AppSheet imports, demo rows). */
export const UNKNOWN_PERSON = 'Unknown';

/**
 * One card holding a group of rows (`flat` `RecordCard` / `EntryCard`): a
 * day's harvests or sales, one crop's plantings (Gagan, Dec 2026: a card per
 * entry made long lists). The heading says what the group is, the note its
 * total ("9 kg · 3 harvests").
 */
export function GroupCard(props: { title: string; note?: string | null; children: ReactNode; testID?: string }) {
  return (
    <View style={styles.group} testID={props.testID}>
      <View style={styles.groupHead}>
        <Text style={[recordStyles.dayHeader, styles.groupTitle]} numberOfLines={1}>
          {props.title}
        </Text>
        {props.note ? <Text style={[recordStyles.dayHeader, styles.groupNote]}>{props.note}</Text> : null}
      </View>
      <Surface elevation={1} style={styles.groupCard}>
        {props.children}
      </Surface>
    </View>
  );
}

/**
 * One entry in a day's list (a harvest, a sale, an expense): what, how much,
 * then `entryLine` (details, who added it, photos, note). Use it for every
 * entry list so they look the same; `RecordCard` stays for setup lists
 * (customers, plantings, trees).
 */
export function EntryCard(props: {
  title: string;
  value?: string | null;
  details?: (string | null | undefined | false)[];
  by?: string | null;
  photos?: number;
  note?: string | null;
  pending?: boolean;
  error?: string | null;
  onPress?: () => void;
  testID?: string;
  flat?: boolean;
}) {
  const line = entryLine(props);
  return (
    <RecordCard
      flat={props.flat}
      testID={props.testID}
      title={props.title}
      subtitle={line}
      value={props.value}
      pending={props.pending}
      error={props.error}
      onPress={props.onPress}
    />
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
      <Icon source="history" size={15} color={c.muted} />
      <Text style={styles.auditText}>{auditLine(props.row)}</Text>
    </View>
  );
}

/** AppSheet harvest photos the import couldn't copy are a Google Drive page, not an image. */
export function isDriveLink(url: string): boolean {
  return /^https:\/\/drive\.google\.com\//.test(url);
}

/** Photos of an open record: a strip to tap through, and a link for any kept only in Google Drive. */
export function DetailPhotos(props: { urls: string[] }) {
  const drive = props.urls.filter(isDriveLink);
  return (
    <>
      <PhotoStrip uris={props.urls.filter((u) => !isDriveLink(u))} size={104} testID="detail-photos" />
      {drive.map((u, i) => (
        <Button key={u} mode="outlined" icon="open-in-new" textColor={c.primary} onPress={() => void Linking.openURL(u)} style={styles.driveLink} accessibilityLabel={`Open photo ${i + 1} in Google Drive`}>
          {drive.length > 1 ? `Photo ${i + 1} in Google Drive` : 'Photo in Google Drive'}
        </Button>
      ))}
    </>
  );
}

/**
 * An open record, read only: photos first, then one label · value line per
 * filled-in detail (empty ones are left out), the note, and who added /
 * edited it. Editing is a separate step (the sheet's pencil).
 */
export function Details(props: {
  photos?: string[];
  rows: [label: string, value: string | null | undefined][];
  note?: string | null;
  audit?: Parameters<typeof auditLine>[0];
  /** Shown instead of the audit line when a row has none (harvests: "By Ramesh"). */
  by?: string;
  /** Under the photos, e.g. an expense's PDF invoices. */
  files?: ReactNode;
}) {
  return (
    <View style={recordStyles.editor} testID="record-details">
      {props.photos?.length ? <DetailPhotos urls={props.photos} /> : null}
      {props.files}
      <View style={styles.details}>
        {props.rows
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <View key={k} style={styles.detailRow}>
              <Text style={styles.detailLabel}>{k}</Text>
              <Text style={styles.detailValue}>{v}</Text>
            </View>
          ))}
      </View>
      {props.note ? <Text style={styles.detailNote}>{props.note}</Text> : null}
      {props.audit ? <AuditText row={props.audit} /> : props.by ? <Text style={styles.auditText}>{props.by}</Text> : null}
    </View>
  );
}

/** Save / Cancel, and Delete (asks first) for records that can be deleted. */
export function EditorActions(props: { onSave: () => void; onCancel: () => void; onDelete?: () => void; saveLabel?: string }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <View style={styles.actions}>
      <View style={styles.actionRow}>
        <Button
          mode="contained"
          accessibilityLabel={props.saveLabel ?? 'Save'}
          icon="check"
          buttonColor={c.primary}
          textColor={c.onPrimary}
          onPress={props.onSave}
          style={[styles.action, styles.actionWide]}
          contentStyle={styles.actionContent}
          labelStyle={styles.actionLabel}
        >
          {props.saveLabel ?? 'Save'}
        </Button>
        <Button
          mode="outlined"
          accessibilityLabel="Cancel"
          textColor={c.text}
          onPress={props.onCancel}
          style={[styles.action, styles.actionOutlined]}
          contentStyle={styles.actionContent}
          labelStyle={styles.actionLabel}
        >
          Cancel
        </Button>
      </View>
      {props.onDelete ? (
        confirming ? (
          <View style={styles.actionRow}>
            <Button
              mode="contained"
              accessibilityLabel="Yes, delete"
              buttonColor={c.errorText}
              textColor={c.onPrimary}
              onPress={props.onDelete}
              style={[styles.action, styles.actionWide]}
              contentStyle={styles.actionContent}
              labelStyle={styles.actionLabel}
            >
              Yes, delete
            </Button>
            <Button
              mode="outlined"
              accessibilityLabel="Keep it"
              textColor={c.text}
              onPress={() => setConfirming(false)}
              style={[styles.action, styles.actionOutlined]}
              contentStyle={styles.actionContent}
              labelStyle={styles.actionLabel}
            >
              Keep
            </Button>
          </View>
        ) : (
          <Button
            mode="text"
            compact
            accessibilityLabel="Delete"
            icon="trash-can-outline"
            textColor={c.errorText}
            onPress={() => setConfirming(true)}
            style={styles.deleteLink}
            contentStyle={styles.touch}
            labelStyle={styles.deleteText}
          >
            Delete
          </Button>
        )
      ) : null}
    </View>
  );
}

/** Small photo thumbnails; tap one to see them full screen. */
export function Thumbs(props: { urls: string[] }) {
  return <PhotoStrip uris={props.urls} />;
}

/** A big "+" button with a label, for adding a record. */
export function AddButton(props: { label: string; onPress: () => void; testID?: string }) {
  return (
    <Button
      mode="contained"
      accessibilityLabel={props.label}
      testID={props.testID}
      icon="plus-circle"
      buttonColor={c.primary}
      textColor={c.onPrimary}
      onPress={props.onPress}
      style={styles.add}
      contentStyle={styles.addContent}
      labelStyle={styles.addText}
    >
      {props.label}
    </Button>
  );
}

/** Search box with a clear button. */
export function SearchBox(props: { value: string; onChangeText: (t: string) => void; placeholder: string }) {
  return (
    <Surface elevation={0} style={styles.search}>
      <Icon source="magnify" size={20} color={c.muted} />
      <NativeTextInput
        accessibilityLabel={props.placeholder}
        value={props.value}
        onChangeText={props.onChangeText}
        placeholder={props.placeholder}
        placeholderTextColor={c.muted}
        autoCapitalize="none"
        style={styles.searchInput}
      />
      {props.value ? (
        <IconButton
          accessibilityLabel="Clear search"
          icon="close-circle"
          size={20}
          iconColor={c.muted}
          onPress={() => props.onChangeText('')}
          style={styles.searchClear}
        />
      ) : null}
    </Surface>
  );
}

/** Pull down to fetch a fresh copy. */
export function pullToRefresh(onRefresh: () => void, color: string = c.primary) {
  return <RefreshControl refreshing={false} onRefresh={onRefresh} colors={[color]} tintColor={color} />;
}

/** Muted note for empty lists and read-only notices. */
export function Muted(props: { children: ReactNode }) {
  return <Text style={styles.muted}>{props.children}</Text>;
}

/** A form hint (why it can't be saved yet). */
export function Hint(props: { text: string | null }) {
  return props.text ? (
    <HelperText type="error" accessibilityRole="alert" style={styles.hint}>
      {props.text}
    </HelperText>
  ) : null;
}

export const recordStyles = StyleSheet.create({
  body: { padding: 16, gap: 12, paddingBottom: 96 }, // room for the + button
  editor: { gap: 14 },
  summary: {
    backgroundColor: c.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: c.border,
    padding: 14,
    gap: 6,
  },
  summaryLabel: { color: c.muted, fontSize: 13, fontWeight: '600' },
  summaryValue: { color: c.primary, fontSize: 26, fontWeight: '800' },
  summaryMeta: { color: c.muted, fontSize: 14 },
  summaryRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  summaryRowLabel: { flex: 1, color: c.text, fontSize: 14 },
  summaryRowValue: { color: c.text, fontSize: 14, fontWeight: '700' },
  bar: { height: 4, borderRadius: 2, backgroundColor: c.primary, opacity: 0.4 },
  dayHeader: {
    fontSize: 13,
    fontWeight: '700',
    color: c.muted,
    marginTop: 6,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  row2: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
});

const styles = StyleSheet.create({
  touch: { minHeight: TOUCH },
  sync: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: TOUCH,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
  },
  syncWarn: { backgroundColor: c.warnBg },
  offline: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: TOUCH, paddingHorizontal: 12, borderRadius: radius.md, backgroundColor: c.ground },
  offlineText: { flex: 1, fontSize: 14, color: c.muted },
  syncText: { flex: 1, fontSize: 14, fontWeight: '600' },
  syncRefused: { fontSize: 12, fontWeight: '800', color: c.errorText },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chipRowWrap: { flexGrow: 0, marginHorizontal: -16 },
  chipRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 16 },
  sheetBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(22,27,46,0.45)' },
  sheetOutside: { flex: 1 },
  sheet: { maxHeight: '92%', width: '100%', maxWidth: 640, alignSelf: 'center', backgroundColor: c.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  sheetHandle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: c.border, marginTop: 8 },
  details: { gap: 10 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  detailLabel: { fontSize: 14, color: c.muted },
  detailValue: { flexShrink: 1, fontSize: 15, fontWeight: '700', color: c.text, textAlign: 'right' },
  detailNote: { fontSize: 15, color: c.text },
  driveLink: { alignSelf: 'flex-start', borderColor: c.border },
  sheetHead: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16, paddingRight: 4 },
  sheetTitle: { flex: 1, fontWeight: '800', color: c.text },
  sheetClose: { width: TOUCH, height: TOUCH },
  sheetBody: { padding: 16, paddingTop: 4, gap: 14, paddingBottom: 32 },
  snack: { marginBottom: 8 },
  chip: {
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  chipOn: { borderColor: c.primary, backgroundColor: c.primaryTint },
  chipText: {
    fontSize: 15,
    fontWeight: '600',
    color: c.text,
  },
  chipTextOn: { color: c.primary },
  chipHi: { fontSize: 13, fontWeight: '500', color: c.muted },
  field: { gap: 8 },
  pick: { gap: 4 },
  more: { alignSelf: 'flex-start' },
  moreText: { fontSize: 14, fontWeight: '700' },
  fieldLabel: { fontWeight: '700', color: c.text },
  input: { fontSize: 17, backgroundColor: c.surface },
  inputOutline: { borderRadius: radius.md, borderWidth: 2 },
  inputBig: { fontSize: 28, fontWeight: '800', minHeight: 64 },
  inputMulti: { minHeight: 80 },
  affix: { fontSize: 17, fontWeight: '700', color: c.muted },
  affixBig: { fontSize: 26, color: c.primary },
  dateWrap: { gap: 8 },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: c.border,
    borderRadius: radius.md,
    backgroundColor: c.surface,
  },
  dateArrow: { width: 52, height: 52, margin: 0 },
  dateTap: { flex: 1, minHeight: TOUCH, justifyContent: 'center', borderRadius: radius.md },
  dateTapRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  dateText: {
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '700',
    color: c.text,
  },
  segment: {
    flexDirection: 'row',
    backgroundColor: c.primaryTint,
    borderRadius: radius.pill,
    padding: 4,
    gap: 4,
  },
  segmentItem: {
    flex: 1,
    minHeight: TOUCH,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentOn: {
    backgroundColor: c.surface,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  segmentText: { fontSize: 15, fontWeight: '700', color: c.muted },
  segmentTextOn: { color: c.primary },
  card: {
    backgroundColor: c.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: c.border,
    paddingHorizontal: 14,
    paddingVertical: 4,
  },
  row: { backgroundColor: c.surface, paddingHorizontal: 14, paddingVertical: 2, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border, marginTop: -StyleSheet.hairlineWidth },
  group: { gap: 6 },
  groupHead: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  groupTitle: { flex: 1 },
  groupNote: { textTransform: 'none', letterSpacing: 0 },
  groupCard: { backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, overflow: 'hidden' },
  cardPending: { borderLeftWidth: 4, borderLeftColor: c.badgeBg },
  cardError: { borderColor: c.errorText },
  cardOpen: { borderColor: c.primary, borderWidth: 2, paddingBottom: 14 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardTap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 60,
    paddingVertical: 8,
  },
  cardMain: { flex: 1, gap: 2 },
  cardTitle: { fontWeight: '700', color: c.text },
  cardSub: { color: c.muted },
  cardValue: { fontSize: 17, fontWeight: '800', color: c.primary },
  cardErrorText: { fontSize: 13, color: c.errorText, paddingBottom: 8 },
  badge: {
    fontSize: 12,
    fontWeight: '800',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  audit: { flexDirection: 'row', gap: 6, alignItems: 'flex-start' },
  auditText: { flex: 1, fontSize: 12.5, color: c.muted },
  actions: { gap: 8 },
  actionRow: { flexDirection: 'row', gap: 10 },
  action: { flex: 1, borderRadius: radius.md },
  actionWide: { flex: 2 },
  actionOutlined: {
    borderWidth: 2,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  actionContent: { minHeight: 52 },
  actionLabel: { fontSize: 15, fontWeight: '800' },
  deleteLink: { alignSelf: 'flex-start' },
  deleteText: { fontSize: 15, fontWeight: '700' },
  add: { borderRadius: radius.lg },
  addContent: { minHeight: 56 },
  addText: { fontSize: 17, fontWeight: '800' },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 2,
    borderColor: c.border,
    borderRadius: radius.pill,
    backgroundColor: c.surface,
    paddingLeft: 14,
    minHeight: 50,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    outlineWidth: 0,
    fontSize: 16,
    color: c.text,
    paddingVertical: 8,
  },
  searchClear: { width: TOUCH, height: TOUCH, margin: 0 },
  muted: { fontSize: 14, color: c.muted },
  hint: { fontSize: 14, fontWeight: '700', paddingHorizontal: 0 },
});
