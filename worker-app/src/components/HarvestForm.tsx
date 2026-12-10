import { bi, biParts, cropParts, useLang } from '../lib/lang';
import { useState } from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Switch, Text, TextInput } from 'react-native-paper';
import { cropIcon } from '../lib/cropIcon';
import { byFarmUse, recentRow, rememberCropPick, searchCrops, suggestCrops, type CropUse } from '../lib/cropSuggest';
import { CHECK_EVERY_SAVE, todayISO } from '../lib/draft';
import { GRADES, formatKg, harvestProblem, kgWarning, parseKg, pressKg, sameDayTwin, twinWarning, usualKg, yesterdayISO } from '../lib/harvest';
import type { PendingPhoto } from '../lib/outbox';
import type { Crop, Grade } from '../lib/types';
import { EntryCheck, KgPad, type CheckRow } from './EntryCheck';
import { PhotoAdd } from './PhotoAdd';
import { VoiceNoteAdd } from './VoiceNote';
import { radius, useMode, usePalette, type Palette } from './theme';
import { Banner, Button, Heading, Tap, TextField, TextLink } from './ui';
import { NewCropLink, withAdded } from './NewCrop';
import { DateField } from './records';
import { formatDate } from '../lib/records/format';
import { KEYS } from '../lib/storage';
import { useSaved } from '../lib/useSaved';
import { photoReadNote } from '../lib/harvestPhoto';
import type { HarvestPhotoReader } from '../lib/useHarvestPhotoReader';


/** What the form hands back when the worker taps Save. */
export interface HarvestDraft {
  date: string;
  cropId: string;
  kg: number;
  grade: Grade | null;
  note: string;
  photos: PendingPhoto[];
}

/** Workers see the crop search box only past this many crops (owners always). */
const SEARCH_FROM = 6;

/** Pictures for the grades: easier than words for everyone. */
const GRADE_FACE: Record<Grade, string> = { HIGH: '😀', MEDIUM: '🙂', LOW: '😕' };

/**
 * Add Harvest on one screen: crop tiles (Recent first) → weight on a big
 * number pad → grade faces (optional) → photo → Save. Today is the default
 * day. A weight far above the crop's usual (`usualKg` from past picks and
 * `history`) shows a warning and a picture check before saving, and so does
 * one that looks saved already (same crop, day and about the same kg:
 * `sameDayTwin`, from the same offline lists).
 * Used by workers (saved to the outbox) and owners. The crop list offers
 * "Recent" crops first (`suggestCrops`, all offline) with the rest behind
 * "All crops", and a search box.
 */
export function HarvestForm(props: {
  crops: Crop[];
  onSave: (draft: HarvestDraft) => Promise<string | null>;
  /** Whose picks to remember on this phone (farm id for owners, worker id for workers). */
  scope?: string;
  /** Recent harvests already on the phone (owner's saved list), newest first. */
  history?: CropUse[];
  /**
   * Owners whose farm has the form help on: a switch lets them turn on
   * "AI fills the form from the scale photo" (off by default, remembered on
   * the phone). On, the photo goes first and fills the weight and crop
   * (only what is still empty); off, it is a plain photo.
   */
  readPhoto?: HarvestPhotoReader | null;
  /**
   * Other people's harvests the phone knows (the farm's list), only for the
   * duplicate check, so they don't change this person's Recent crops or usual kg.
   */
  others?: CropUse[];
}) {
  useLang();
  const p = usePalette();
  const s = makeStyles(p);
  const owner = useMode() === 'owner';
  const t = (en: string, hi: string) => (owner ? en : bi(en, hi));
  // Owner screens are English only; worker screens follow the phone's language.
  const parts = (en: string, hi?: string) => (owner ? { main: en, second: undefined } : biParts(en, hi));
  const [date, setDate] = useState(todayISO());
  const [cropId, setCropId] = useState<string | null>(null);
  const [kgText, setKgText] = useState('');
  const [grade, setGrade] = useState<Grade | null>(null);
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [voice, setVoice] = useState<PendingPhoto | null>(null);
  const [note, setNote] = useState('');
  const [noteOpen, setNoteOpen] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [check, setCheck] = useState<CheckRow[] | null>(null);
  // What the check warns about: a likely duplicate first, else the weight.
  const [checkWarning, setCheckWarning] = useState<string | null>(null);
  const [allOpen, setAllOpen] = useState(false);
  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState<{ tone: 'info' | 'warn'; text: string } | null>(null);
  // Gagan, Dec 2026: AI autofill on by default; the switch turns it off (a plain photo).
  const [autofillOn, setAutofillOn] = useSaved<boolean>(props.readPhoto ? KEYS.harvestAutofill : null, true);
  const autofill = !!props.readPhoto && autofillOn;

  // Trees (Neem, Sheesham…) are planted and tracked, not harvested.
  const [added, setAdded] = useState<Crop[]>([]);
  const crops = byFarmUse(withAdded(props.crops, added).filter((c) => c.category !== 'TREE'));
  const [query, setQuery] = useState('');
  const [picks] = useSaved<CropUse[]>(props.scope ? `${KEYS.reads}.cropPicks.${props.scope}` : null, []);
  const uses = [...picks, ...(props.history ?? [])];
  // A few dozen uses at most: cheap enough to work out on every render.
  const recentIds = recentRow(suggestCrops(uses, new Set(crops.map((c) => c.id))), crops);
  const searching = query.trim() !== '';
  // A crop picked from outside the Recent row (e.g. one just added) joins it, so it stays in sight.
  const rowIds = cropId && !recentIds.includes(cropId) && crops.some((c) => c.id === cropId) ? [cropId, ...recentIds] : recentIds;
  const recent = searching ? [] : rowIds.map((id) => crops.find((c) => c.id === id) as Crop);
  const others = searching ? searchCrops(crops, query) : crops.filter((c) => !rowIds.includes(c.id));
  // With a Recent row, the rest wait behind "All crops" so the screen stays short.
  const shown = searching || allOpen || recent.length === 0 ? others : [];
  const kg = parseKg(kgText);
  const crop = crops.find((c) => c.id === cropId);
  const usual = cropId ? usualKg(uses, cropId) : null;
  const warning = kgWarning(kg, usual);
  const today = todayISO();
  const yesterday = yesterdayISO();

  function tile(c: Crop) {
    const on = c.id === cropId;
    const name = cropParts(c.name, c.localName, owner);
    return (
      <Tap
        key={c.id}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        accessibilityLabel={c.name}
        onPress={() => {
          setCropId(c.id);
          setHint(null);
        }}
        style={[s.tile, on && s.tileOn]}
      >
        {cropPicture(c, s)}
        <Text numberOfLines={1} style={[s.tileEn, on && s.textOn]}>
          {name.main}
        </Text>
        {name.second ? (
          <Text numberOfLines={1} style={s.tileHi}>
            {name.second}
          </Text>
        ) : null}
      </Tap>
    );
  }

  /** Photos changed; with autofill on, a newly added photo fills in what is still empty. */
  async function photosChanged(next: PendingPhoto[]) {
    const added = next.length > photos.length ? next[photos.length] : null;
    setPhotos(next);
    const reader = props.readPhoto;
    // Only photos are read (a short video rides along as it is).
    if (!added || !reader || !autofill || !added.mimeType.startsWith('image/')) return;
    setReading(true);
    setReadNote(null);
    const read = await reader(added);
    setReading(false);
    if (typeof read === 'string') {
      setReadNote({ tone: 'warn', text: read });
      return;
    }
    const found = read.cropId ? crops.find((c) => c.id === read.cropId) : undefined;
    if (read.kg !== null) setKgText((x) => x || String(read.kg));
    if (found) setCropId((x) => x ?? found.id);
    setHint(null);
    setReadNote(photoReadNote(read, found?.name ?? null));
  }

  const photoSection = (
    <View style={s.readBox} testID={autofill ? 'photo-first' : 'photo-section'}>
      {props.readPhoto ? (
        <View style={s.switchRow}>
          <Text style={s.switchText}>AI fills the form from the scale photo</Text>
          <Switch
            testID="autofill-switch"
            accessibilityLabel="AI fills the form from the scale photo"
            value={autofill}
            color={p.primary}
            onValueChange={(on) => {
              setAutofillOn(on);
              setReadNote(null);
            }}
          />
        </View>
      ) : null}
      <PhotoAdd
        photos={photos}
        onChange={(next) => void photosChanged(next)}
        tips="harvest"
        label="Harvest photo"
        en={autofill ? 'Photo of the scale: fills the form' : 'Photo of the scale'}
        hi="तराज़ू की फोटो"
      />
      {reading ? (
        <View style={s.readingRow}>
          <ActivityIndicator size="small" color={p.primary} />
          <Text style={s.muted}>Reading the photo…</Text>
        </View>
      ) : null}
      {readNote ? (
        <Banner tone={readNote.tone} testID="photo-read">
          {readNote.text}
        </Banner>
      ) : null}
    </View>
  );

  function save() {
    const problem = harvestProblem({ cropId, kg });
    setHint(problem);
    if (problem) return;
    // Same crop, same day, about the same kg already on the phone: likely saved twice (Gagan, Dec 2026).
    const twin = sameDayTwin([...uses, ...(props.others ?? [])], { cropId: cropId as string, date, kg: kg as number });
    if (CHECK_EVERY_SAVE || warning || twin) {
      setCheckWarning(
        twin
          ? t(...twinWarning(twin.kg as number, date === today ? 'today' : date === yesterday ? 'yesterday' : formatDate(date), twin.by))
          : warning,
      );
      const g = GRADES.find((x) => x.value === grade);
      setCheck([
        { emoji: '🌿', text: t((crop as Crop).name, (crop as Crop).localName ?? (crop as Crop).name) },
        { emoji: '⚖️', text: t(formatKg(kg as number), `${kg} किलो`) },
        ...(g ? [{ emoji: GRADE_FACE[g.value], text: t(g.en, g.hi) }] : []),
        { emoji: '📅', text: date === today ? t('Today', 'आज') : date === yesterday ? t('Yesterday', 'कल') : formatDate(date) },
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
    const error = await props.onSave({ date, cropId: cropId as string, kg: kg as number, grade, note, photos: voice ? [...photos, voice] : photos });
    setSaving(false);
    if (!error && props.scope) void rememberCropPick(props.scope, { cropId: cropId as string, date, kg: kg as number });
    setHint(error);
  }

  return (
    <>
      <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
        {autofill ? photoSection : null}
        <Heading en="Which crop?" hi="कौन सी फसल?" />
        {owner || crops.length > SEARCH_FROM || searching ? (
          <TextField
            label={t('Search crop', 'फसल खोजें')}
            accessibilityLabel="Search crop"
            value={query}
            onChangeText={setQuery}
            autoCorrect={false}
            right={searching ? <TextInput.Icon icon="close" accessibilityLabel="Clear search" onPress={() => setQuery('')} /> : undefined}
          />
        ) : null}
        {recent.length ? (
          <View style={s.grid} testID="recent-crops">
            {recent.map(tile)}
          </View>
        ) : null}
        {shown.length ? <View style={s.grid}>{shown.map(tile)}</View> : null}
        {!searching && !allOpen && recent.length > 0 && others.length > 0 ? (
          <TextLink label={t(`All crops (${others.length})`, `सभी फसलें (${others.length})`)} icon="chevron-down" onPress={() => setAllOpen(true)} />
        ) : null}
        {crops.length === 0 ? <Text style={s.muted}>{t('No crops yet. Ask the owner to add them.', 'अभी कोई फसल नहीं। मालिक से जोड़ने को कहें।')}</Text> : null}
        {searching && others.length === 0 ? <Text style={s.muted}>{t('No crop matches', 'कोई फसल नहीं मिली')}</Text> : null}
        <NewCropLink
          initialName={searching && others.length === 0 ? query : undefined}
          onAdded={(c) => {
            setQuery('');
            setAdded((xs) => [...xs, c]);
            setCropId(c.id);
          }}
        />

        <Heading en="Weight" hi="वज़न" />
        <View style={[s.kgBox, warning ? s.kgBoxWarn : null]} accessible accessibilityLabel={`Weight ${kgText || '0'} kg`} testID="kg-display">
          <Text style={[s.kgValue, !kgText && s.kgEmpty]}>{kgText || '0'}</Text>
          <Text style={s.kgUnit}>{t('kg', 'किलो')}</Text>
        </View>
        {warning ? <Banner tone="warn" testID="kg-warning">{warning}</Banner> : null}
        <KgPad
          onKey={(key) => {
            setKgText((x) => pressKg(x, key));
            setHint(null);
          }}
        />

        <Heading en="Quality" hi="गुणवत्ता" />
        <View style={s.row}>
          {GRADES.map((g) => {
            const on = g.value === grade;
            return (
              <Tap
                key={g.value}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`Grade ${g.en}`}
                onPress={() => setGrade(on ? null : g.value)}
                style={[s.option, on && s.tileOn]}
              >
                <Text style={s.face}>{GRADE_FACE[g.value]}</Text>
                <Text style={[s.optionEn, on && s.textOn]}>{parts(g.en, g.hi).main}</Text>
                {parts(g.en, g.hi).second ? <Text style={s.tileHi}>{g.hi}</Text> : null}
              </Tap>
            );
          })}
        </View>

        {/* Owners may record any earlier day (calendar, today by default); workers record today or yesterday. */}
        {owner ? (
          <View testID="harvest-day">
            <Heading en="Day" hi="दिन" />
            <DateField value={date} onChange={setDate} />
          </View>
        ) : (
          <View style={s.row}>
            {[
              { value: today, en: 'Today', hi: 'आज' },
              { value: yesterday, en: 'Yesterday', hi: 'कल' },
            ].map((d) => {
              const on = d.value === date;
              return (
                <Tap
                  key={d.en}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={d.en}
                  onPress={() => setDate(d.value)}
                  style={[s.day, on && s.tileOn]}
                >
                  <Text style={[s.dayText, on && s.textOn]}>📅 {t(d.en, d.hi)}</Text>
                </Tap>
              );
            })}
          </View>
        )}

        {autofill ? null : photoSection}

        <VoiceNoteAdd note={voice} onChange={setVoice} />

        {noteOpen || note ? (
          <TextField
            label={t('Note', 'टिप्पणी')}
            accessibilityLabel="Note"
            multiline
            autoFocus={noteOpen && !note}
            placeholder="e.g. some pods over-mature"
            value={note}
            onChangeText={setNote}
          />
        ) : (
          <TextLink label={t('Note', 'टिप्पणी')} icon="pencil" onPress={() => setNoteOpen(true)} />
        )}
      </ScrollView>

      {hint ? <Banner tone="warn">{hint}</Banner> : null}
      <View style={s.footer}>
        <Button label={t('Save', 'सेव करें')} icon="check" onPress={save} busy={saving} testID="save-harvest" />
      </View>
      <EntryCheck rows={check} warning={checkWarning} onYes={() => void send()} onChange={() => setCheck(null)} />
    </>
  );
}

/** The tile's picture (`cropIcon`): a bundled drawing or a big emoji; hidden from screen readers (the name is the label). */
function cropPicture(c: Crop, s: ReturnType<typeof makeStyles>) {
  const pic = cropIcon(c);
  const id = `crop-icon-${c.id}`;
  return pic.image !== undefined ? (
    <Image source={pic.image} style={s.tileImage} accessible={false} importantForAccessibility="no" testID={id} />
  ) : (
    <Text style={s.tileIcon} accessible={false} importantForAccessibility="no" testID={id}>
      {pic.text}
    </Text>
  );
}

function makeStyles(p: Palette) {
  const box = { backgroundColor: p.surface, borderColor: p.border, borderWidth: 2, borderRadius: radius.md };
  return StyleSheet.create({
    body: { padding: 16, gap: 12, paddingBottom: 24 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    tile: { ...box, width: '31.8%', minHeight: 96, alignItems: 'center', justifyContent: 'center', padding: 4 },
    tileIcon: { fontSize: 34, lineHeight: 42 },
    tileImage: { width: 42, height: 42 },
    tileOn: { backgroundColor: p.primaryTint, borderColor: p.primary },
    tileEn: { fontSize: 15, fontWeight: '700', color: p.text },
    tileHi: { fontSize: 12, color: p.muted },
    textOn: { color: p.primary },
    muted: { fontSize: 14, color: p.muted },
    kgBox: { ...box, borderColor: p.primary, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: 8, paddingVertical: 6 },
    kgBoxWarn: { borderColor: p.warnText, backgroundColor: p.warnBg },
    kgValue: { fontSize: 40, fontWeight: '800', color: p.text },
    kgEmpty: { color: p.border },
    kgUnit: { fontSize: 18, fontWeight: '700', color: p.muted },
    row: { flexDirection: 'row', gap: 8 },
    option: { ...box, flex: 1, minHeight: 72, alignItems: 'center', justifyContent: 'center', padding: 4 },
    face: { fontSize: 26 },
    optionEn: { fontSize: 14, fontWeight: '700', color: p.text },
    day: { ...box, flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
    dayText: { fontSize: 15, fontWeight: '700', color: p.text },
    readBox: { gap: 8 },
    readingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    switchText: { flex: 1, fontSize: 14, color: p.text },
    footer: { padding: 16, backgroundColor: p.surface, borderTopWidth: 1, borderTopColor: p.border },
  });
}
