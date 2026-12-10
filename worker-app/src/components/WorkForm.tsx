import { bi, useLang } from '../lib/lang';
import { useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Icon, Surface, Text, TouchableRipple } from 'react-native-paper';
import { CHECK_EVERY_SAVE, LONG_HOURS, MANY_WORKERS, labourHours, lineFrom, sameAsLabel, stepHours, stepWorkers, todayISO, usableLines, workLabel, workLooksOdd, type LastWork } from '../lib/draft';
import { yesterdayISO } from '../lib/harvest';
import { SCREEN_HELP } from '../lib/speak';
import type { PendingPhoto } from '../lib/outbox';
import { formatDate } from '../lib/records/format';
import type { ActivityType, LineInput, Zone } from '../lib/types';
import { ActivityGrid, Stepper, ZoneChips } from './pickers';
import { EntryCheck, type CheckRow } from './EntryCheck';
import { FeatureTip } from './FeatureTip';
import { PhotoAdd } from './PhotoAdd';
import { VoiceNoteAdd } from './VoiceNote';
import { radius, useMode, usePalette } from './theme';
import { Banner, Button, Header, Heading, Tap, TextField, TextLink } from './ui';

/** What "Tell the app" fills in on the form itself (the owner screen handles who and which day). */
export interface WorkTold {
  lines: LineInput[];
  note: string | null;
}

export interface WorkDraft {
  lines: LineInput[];
  note: string;
  photos: PendingPhoto[];
  /** "Weeding · Okra Field, Irrigation"; left out for a note alone. */
  label?: string;
}

/**
 * Record work on one screen: what (big picture tiles) → where → people and
 * hours → photo → Save. It opens filled in with the usual: the field and
 * hours of the last entry saved on this phone, 1 person (the worker).
 * "Same as yesterday" fills it all from the last entry in one tap. Very
 * long days or many people get a picture check before saving
 * (`workLooksOdd`, or every save with `CHECK_EVERY_SAVE`). Shared by workers
 * (saved on the phone) and owners (`extra` adds who and which day).
 * `onSave` resolves to an error message, or null when it worked.
 */
export function WorkForm(props: {
  catalog: { activityTypes: ActivityType[]; zones: Zone[] };
  last: LastWork | null;
  title: string;
  subtitle?: string;
  badge?: string;
  /** Shown at the top (owners: who did it, which day). */
  extra?: ReactNode;
  onLeave: () => void;
  onSave: (draft: WorkDraft) => Promise<string | null>;
  /**
   * Owners with the form help on: say (keyboard mic) or type what was done
   * and it fills the form. Answers what to fill, or a message to show.
   */
  tell?: ((text: string) => Promise<WorkTold | string>) | null;
}) {
  useLang();
  const p = usePalette();
  const owner = useMode() === 'owner';
  // Workers read English · Hindi; owner screens are English only.
  const t = (en: string, hi: string) => (owner ? en : bi(en, hi));
  const pickFirst = t('Pick the work first', 'पहले काम चुनें');
  const { catalog } = props;
  const repeat = props.last ? usableLines(props.last.lines, catalog) : [];
  const usual = repeat[0];
  const [activityTypeId, setActivityTypeId] = useState<string | null>(null);
  // Until the worker picks, the field and hours follow the last entry (which loads a moment after opening).
  const [zonePick, setZoneId] = useState<string | null | undefined>(undefined);
  const [workers, setWorkers] = useState(1);
  const [hoursPick, setHours] = useState<number | undefined>(undefined);
  const zoneId = zonePick === undefined ? (usual?.zoneId ?? null) : zonePick;
  const hours = hoursPick ?? usual?.hoursEach ?? 2;
  const [lines, setLines] = useState<LineInput[]>([]);
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [voice, setVoice] = useState<PendingPhoto | null>(null);
  const [note, setNote] = useState('');
  const [noteOpen, setNoteOpen] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [check, setCheck] = useState<CheckRow[] | null>(null);
  const [told, setTold] = useState('');
  const [telling, setTelling] = useState(false);
  const [tellNote, setTellNote] = useState<{ tone: 'info' | 'warn'; text: string } | null>(null);

  const current = lineFrom({ activityTypeId, zoneId, workerCount: workers, hoursEach: hours });
  const typeName = (id: string) => catalog.activityTypes.find((a) => a.id === id)?.name ?? 'Work';
  const zoneName = (id?: string) => (id ? catalog.zones.find((z) => z.id === id)?.name : undefined);
  const all = current ? [...lines, current] : lines;

  function pickWork(id: string) {
    setHint(null);
    setActivityTypeId(id);
  }

  function sameAsLast() {
    const [first, ...rest] = repeat;
    setActivityTypeId(first.activityTypeId);
    setZoneId(first.zoneId ?? null);
    setWorkers(first.workerCount);
    setHours(first.hoursEach);
    setLines(rest);
    setHint(null);
  }

  /** "Tell the app": fill the form from what was said; the person checks it and saves as usual. */
  async function fillFromWords() {
    const teller = props.tell as (text: string) => Promise<WorkTold | string>;
    if (told.trim().length < 2) {
      setTellNote({ tone: 'warn', text: 'Say or type what was done first.' });
      return;
    }
    setTelling(true);
    setTellNote(null);
    const r = await teller(told);
    setTelling(false);
    if (typeof r === 'string') {
      setTellNote({ tone: 'warn', text: r });
      return;
    }
    // Only work types and fields this phone knows (the catalog may be a moment old).
    const known = r.lines
      .filter((l) => catalog.activityTypes.some((a) => a.id === l.activityTypeId))
      .map((l) => ({ ...l, zoneId: l.zoneId && catalog.zones.some((z) => z.id === l.zoneId) ? l.zoneId : undefined }));
    if (known.length) {
      const [first, ...rest] = known;
      setActivityTypeId(first.activityTypeId);
      setZoneId(first.zoneId ?? null);
      setWorkers(first.workerCount);
      setHours(first.hoursEach);
      setLines(rest);
      setHint(null);
    }
    const extraNote = r.note;
    if (extraNote) setNote((x) => (x.includes(extraNote) ? x : [x, extraNote].filter(Boolean).join('\n')));
    setTellNote(
      known.length
        ? { tone: 'info', text: `Filled in: ${workLabel(known, typeName, zoneName)}. Check it before saving.` }
        : { tone: 'warn', text: 'Couldn’t tell which work. Pick it below.' },
    );
  }

  function addMore() {
    if (!current) {
      setHint(pickFirst);
      return;
    }
    setLines([...lines, current]);
    setActivityTypeId(null);
  }

  function save() {
    if (all.length === 0 && !note.trim() && !voice) {
      setHint(pickFirst);
      return;
    }
    if (CHECK_EVERY_SAVE || workLooksOdd(all)) {
      setCheck([
        ...all.map((l) => ({
          emoji: '🧑‍🌾',
          text: `${workLabel([l], typeName, zoneName)}\n${l.workerCount} × ${l.hoursEach} h = ${labourHours(l)} h`,
        })),
        ...(photos.length ? [{ emoji: '📷', text: t(`Photos: ${photos.length}`, `फोटो: ${photos.length}`) }] : []),
        ...(voice ? [{ emoji: '🎤', text: t('Voice note', 'आवाज़ नोट') }] : []),
      ]);
      return;
    }
    void send();
  }

  async function send() {
    setCheck(null);
    setSaving(true);
    const media = voice ? [...photos, voice] : photos;
    const error = await props.onSave({ lines: all, note, photos: media, ...(all.length ? { label: workLabel(all, typeName, zoneName) } : {}) });
    if (error) {
      setHint(error);
      setSaving(false);
    }
  }

  const same = props.last ? sameAsLabel(props.last.date, todayISO(), yesterdayISO(), formatDate) : null;
  const untouched = !activityTypeId && lines.length === 0;

  return (
    <>
      <Header title={props.title} subtitle={props.subtitle} badge={props.badge} onBack={props.onLeave} speak={SCREEN_HELP.work} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {props.tell ? (
          <View style={styles.tellBox} testID="tell-box">
            <FeatureTip id="2026-12-tell-work" />
            <TextField
              label="Tell the app"
              accessibilityLabel="Tell the app"
              multiline
              placeholder="Speak with the keyboard mic or type: “3 log, bhindi khet, 4 ghante nirai”"
              value={told}
              onChangeText={setTold}
              maxLength={1000}
            />
            {telling ? (
              <View style={styles.tellingRow}>
                <ActivityIndicator size="small" color={p.primary} />
                <Text style={{ color: p.muted }}>Filling in the form…</Text>
              </View>
            ) : (
              <Button label="Fill the form" icon="text" variant="secondary" onPress={() => void fillFromWords()} testID="tell-fill" />
            )}
            {tellNote ? (
              <Banner tone={tellNote.tone} testID="tell-note">
                {tellNote.text}
              </Banner>
            ) : null}
          </View>
        ) : null}
        {props.extra}
        {lines.length > 0 ? (
          <View style={[styles.card, { backgroundColor: p.surface, borderColor: p.border }]}>
            <Heading en="This entry" hi="इस एंट्री में" />
            {lines.map((l, i) => (
              <View key={i} style={[styles.lineRow, { backgroundColor: p.ground }]}>
                <Icon source="check" size={20} color={p.primary} />
                <Text style={[styles.lineText, { color: p.text }]}>
                  {[zoneName(l.zoneId), typeName(l.activityTypeId)].filter(Boolean).join(' · ')}
                  {'\n'}
                  <Text style={[styles.lineMeta, { color: p.muted }]}>
                    {l.workerCount} × {l.hoursEach} h
                  </Text>
                </Text>
                <Text style={[styles.lineHours, { color: p.text }]}>{labourHours(l)} h</Text>
                <Tap
                  accessibilityRole="button"
                  accessibilityLabel={`Remove line ${i + 1}`}
                  onPress={() => setLines(lines.filter((_, j) => j !== i))}
                  style={styles.remove}
                >
                  <Icon source="close" size={20} color={p.muted} />
                </Tap>
              </View>
            ))}
          </View>
        ) : null}

        {repeat.length > 0 && untouched ? (
          <Surface elevation={1} style={[styles.same, { backgroundColor: p.primaryTint, borderColor: p.primary }]}>
            <TouchableRipple accessibilityRole="button" testID="same-as-last" onPress={sameAsLast} rippleColor={p.primaryTint} style={styles.sameInner}>
              <>
                <Icon source="history" size={28} color={p.primary} />
                <View style={styles.sameText}>
                  <Text style={[styles.sameTitle, { color: p.primary }]}>{t((same as { en: string }).en, (same as { hi: string }).hi)}</Text>
                  <Text style={[styles.sameMeta, { color: p.text }]}>{workLabel(repeat, typeName, zoneName)}</Text>
                </View>
                <Icon source="chevron-right" size={24} color={p.primary} />
              </>
            </TouchableRipple>
          </Surface>
        ) : null}

        <Heading en="What work?" hi="क्या काम किया?" />
        <ActivityGrid types={catalog.activityTypes} selectedId={activityTypeId} onSelect={pickWork} />

        {catalog.zones.length ? (
          <>
            <Heading en="Where?" hi="कहाँ?" />
            <ZoneChips zones={catalog.zones} selectedId={zoneId} onSelect={setZoneId} />
          </>
        ) : null}

        <Heading en="People and hours" hi="कितने लोग, कितने घंटे?" />
        <View style={styles.steppers}>
          <Stepper
            label={t('People', 'लोग')}
            unitLabel="workers"
            value={workers}
            onMinus={() => setWorkers(stepWorkers(workers, -1))}
            onPlus={() => setWorkers(stepWorkers(workers, 1))}
          />
          <Stepper
            label={t('Hours each', 'घंटे')}
            unitLabel="hours"
            value={hours}
            onMinus={() => setHours(stepHours(hours, -1))}
            onPlus={() => setHours(stepHours(hours, 1))}
          />
        </View>
        <Text style={[styles.total, { color: p.muted }]}>= {labourHours({ workerCount: workers, hoursEach: hours })} {t('labour-hours', 'कुल घंटे')}</Text>

        <PhotoAdd photos={photos} onChange={setPhotos} label="Work photo" />
        <VoiceNoteAdd note={voice} onChange={setVoice} />

        {noteOpen || note ? (
          <TextField
            label={t('Note', 'टिप्पणी')}
            accessibilityLabel="Note"
            multiline
            autoFocus={noteOpen && !note}
            placeholder={owner ? 'Anything to remember?' : bi('Anything else to tell the owner?', 'मालिक को कुछ और बताना है?')}
            value={note}
            onChangeText={setNote}
          />
        ) : null}
        <View style={styles.links}>
          {noteOpen || note ? null : <TextLink label={t('Note', 'टिप्पणी')} icon="pencil" onPress={() => setNoteOpen(true)} />}
          <TextLink label={t('More work', 'और काम')} icon="plus" onPress={addMore} />
        </View>
      </ScrollView>

      {hint ? <Banner tone="warn">{hint}</Banner> : null}
      <View style={[styles.footer, { backgroundColor: p.surface, borderTopColor: p.border }]}>
        <Button label={t('Save', 'सेव करें')} icon="check" onPress={save} busy={saving} testID="save" />
      </View>
      <EntryCheck
        rows={check}
        warning={t(`${LONG_HOURS}+ hours or ${MANY_WORKERS}+ people is a lot. Check it.`, 'बहुत ज़्यादा घंटे या लोग। जाँच लें।')}
        onYes={() => void send()}
        onChange={() => setCheck(null)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 12, paddingBottom: 24 },
  card: { borderRadius: radius.lg, borderWidth: 1, padding: 12, gap: 8 },
  lineRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: radius.sm, padding: 10 },
  lineText: { flex: 1, fontSize: 14, fontWeight: '600' },
  lineMeta: { fontSize: 13, fontWeight: '400' },
  lineHours: { fontSize: 15, fontWeight: '700' },
  remove: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  same: { borderRadius: radius.lg, borderWidth: 2 },
  sameInner: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.lg },
  sameText: { flex: 1, gap: 2 },
  sameTitle: { fontSize: 16, fontWeight: '800' },
  sameMeta: { fontSize: 13 },
  steppers: { flexDirection: 'row', gap: 10 },
  tellBox: { gap: 8 },
  tellingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  total: { fontSize: 13 },
  links: { flexDirection: 'row', justifyContent: 'space-around', flexWrap: 'wrap', gap: 8 },
  footer: { padding: 16, borderTopWidth: 1 },
});
