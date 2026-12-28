import { useEffect, useState } from 'react';
import type { IconName } from '../components/FarmIcons';
import { useOwner } from './owner';
import { farmCan } from './permissions';
import { KEYS, load, save } from './storage';
import type { MemberFarm } from './types';

/**
 * Telling people about a new feature (Gagan, Dec 2026: "only whenever we
 * launch a key feature… follow global standard for great apps"). The rule:
 *
 * - Only key features get one (`announce: true`). Routine changes, fixes and
 *   small polish never do; leave them out of this list or set `false`.
 * - Shown in context, not on launch: a small tip next to the new control,
 *   the first time the person reaches that screen (`<FeatureTip id>`).
 *   A truly big launch may use `big: true`: a short bottom sheet on that
 *   screen instead.
 * - At most one tip per app session, dismissible ("Got it" or ✕), and
 *   never shown again: it counts as seen as soon as it shows.
 * - Only to people it applies to (`applies`, by permission, never by role
 *   name), never while an Owner uses "View as". Owner screens are English
 *   only; Hindi (`titleHi` / `bodyHi`) is for worker screens, like the intro.
 *
 * Add one by adding an item with a new `id` (never reuse or rename one:
 * ids are what each person has seen) and putting `<FeatureTip id>` next to
 * the control. Owner side for now (`useOwner`).
 */
/** For anyone who sees the field (several tips share it). */
const readsField = (farm: MemberFarm | null) => farmCan(farm, 'field:read');

export interface FeatureNews {
  /** Stable and unique, e.g. `2026-12-harvest-photo`. */
  id: string;
  /** Key feature worth telling people about. False = never shown. */
  announce: boolean;
  /** A big launch: a bottom sheet instead of the inline tip. */
  big?: boolean;
  icon: IconName;
  title: string;
  body: string;
  titleHi?: string;
  bodyHi?: string;
  /** Whether it applies to this person: by permission, never by role name. */
  applies: (farm: MemberFarm | null) => boolean;
}

/**
 * Retired ids, never to be used again: `2026-12-harvest-photo` (the scale
 * photo filling the harvest form, turned off Dec 2026).
 */
export const WHATS_NEW: FeatureNews[] = [
  {
    id: '2026-12-photo-search',
    announce: true,
    applies: readsField,
    icon: 'magnify',
    title: 'New: search photos',
    titleHi: 'नया: फ़ोटो खोजें',
    bodyHi: 'फ़सल, जगह या महीना लिखें, जैसे “okra oct” या “भिंडी”। किसी फ़ोटो पर तारा लगाएँ, तो वह “To show” में एक टैप पर मिलेगी।',
    body: 'Type a crop, a place or a month, like “okra oct” or “भिंडी”. Star your best photos and they wait under “To show”, one tap away.',
  },
  {
    id: '2026-12-harvest-report',
    announce: true,
    applies: (farm) => farmCan(farm, 'field:write'),
    icon: 'image',
    title: 'New: share a harvest report',
    titleHi: 'नया: फ़सल की रिपोर्ट भेजें',
    bodyHi: 'दिन चुनें, ऐप उन दिनों की फ़सल की तस्वीर बनाता है, AI की लिखी कुछ बातों के साथ, WhatsApp पर भेजने के लिए।',
    body: 'Pick the days and the app makes a picture of their harvests, with a few lines written by AI, to share on WhatsApp.',
  },
  {
    id: '2026-12-best-months',
    announce: true,
    applies: readsField,
    icon: 'calendar',
    title: 'New: best months per crop',
    titleHi: 'नया: हर फ़सल के अच्छे महीने',
    bodyHi: 'ऊपर किसी फ़सल को दबाएँ, या “Best months by crop”, और देखें कि किस महीने सबसे ज़्यादा फ़सल मिलती है।',
    body: 'Tap a crop above, or “Best months by crop”, to see which months it gives the most.',
  },
  {
    id: '2026-12-crop-prices',
    announce: true,
    applies: (farm) => farmCan(farm, 'sales:read'),
    icon: 'calendar',
    title: 'New: crop prices by month',
    titleHi: 'नया: हर महीने फ़सल का भाव',
    bodyHi: 'ऊपर किसी फ़सल को दबाएँ, या “Prices by month”, और देखें कि हर महीने प्रति किलो कितने में बिकी और किन महीनों में भाव सबसे अच्छा मिला।',
    body: 'Tap a crop above, or “Prices by month”, to see the price per kg it sold for each month and which months paid best.',
  },
  {
    id: '2026-12-work-log',
    announce: true,
    applies: readsField,
    icon: 'clock-outline',
    title: 'New: see the work log',
    titleHi: 'नया: सारा काम एक जगह',
    bodyHi: 'यह कार्ड दबाएँ, या Field → Work, और हर काम देखें: किसने, क्या काम, कौन सा खेत, घंटे, नोट और फ़ोटो।',
    body: 'Tap this card, or Field → Work, to see every work entry: who, what work, which field, hours, notes and photos.',
  },
  {
    id: '2026-12-tell-work',
    announce: true,
    applies: (farm) => farmCan(farm, 'field:write'),
    icon: 'text',
    title: 'New: say the work',
    titleHi: 'नया: काम बोलकर लिखें',
    body: 'Tap the keyboard mic below and say what was done, in Hindi or English. Then “Fill the form”, check it and Save.',
    bodyHi: 'नीचे कीबोर्ड का माइक दबाएँ और बोलें क्या काम हुआ। फिर “Fill the form”, जाँचें और सेव करें।',
  },
  {
    id: '2026-12-tasks',
    announce: true,
    applies: (farm) => farmCan(farm, 'field:write'),
    icon: 'account-check',
    title: 'New: tasks',
    titleHi: 'नया: काम सौंपें',
    bodyHi: 'मालिक यहाँ एक या ज़्यादा मैनेजर को काम देते हैं। कोई भी Done दबाए, तारीख और फ़ोटो डाले, तो काम सबके लिए पूरा। मैनेजर अपने लिए भी काम जोड़ सकते हैं।',
    body: 'Owners give a task to one or more Managers here. Any one of them taps Done, adds the day and a photo, and it is done for everyone. Managers can add their own too.',
  },
  {
    id: '2026-12-latest-updates',
    announce: true,
    applies: readsField,
    icon: 'clock-outline',
    title: 'New: latest updates first',
    titleHi: 'नया: सबसे नई ख़बर सबसे ऊपर',
    bodyHi: 'बिक्री, तुड़ाई, काम, फ़ोटो और काम (टास्क) की ख़बर अब यहाँ दिखती है, सबसे नई पहले। टास्क अब तारीख के पास वाले बटन में हैं।',
    body: 'Sales, harvests, work, photos and task news now show here, newest first. Tasks moved to the pill next to the date.',
  },
  {
    id: '2026-12-planting-checks',
    announce: true,
    applies: (farm) => farmCan(farm, 'field:write'),
    icon: 'sprout',
    title: 'New: plantings stay up to date',
    titleHi: 'नया: बुवाई की जानकारी अपडेट रहती है',
    bodyHi: 'जब किसी फ़सल की तुड़ाई हो पर बुवाई दर्ज न हो, या बुवाई से तुड़ाई रुक जाए, तो यहाँ दिखेगा। एक टैप में जोड़ें, या Finished / Still growing चुनें, चाहें तो फ़ोटो के साथ। Plantings अब Field में है।',
    body: 'When a crop is harvested with no planting logged, or a planting stops giving harvests, it shows here. One tap to add it, or to say Finished or Still growing, with a photo if you like. Plantings are now under Field.',
  },
  {
    id: '2026-12-videos',
    announce: true,
    applies: (farm) => farmCan(farm, 'field:write'),
    icon: 'video',
    title: 'New: videos',
    titleHi: 'नया: वीडियो',
    bodyHi: 'हर फ़ोटो बटन से अब छोटे वीडियो (30 सेकंड तक) भी जोड़ सकते हैं, और गैलरी से एक साथ कई फ़ोटो या वीडियो।',
    body: 'Every photo button now takes short videos too (up to 30 seconds), and several photos or videos at once from the gallery.',
  },
  {
    id: '2026-12-expenses',
    announce: true,
    applies: (farm) => farmCan(farm, 'sales:write'),
    icon: 'cash-multiple',
    title: 'New: farm expenses',
    titleHi: 'नया: खर्चे',
    bodyHi: 'ऊपर Expenses दबाएँ: बिल की फ़ोटो, रकम और किस लिए, बस। खर्चे वाली शीट की सारी पंक्तियाँ भी यहाँ हर दिन आती हैं।',
    body: 'Tap Expenses above: a photo of the bill, the amount and what it was for. The expense sheet\'s rows are copied in here every day too.',
  },
];

type Seen = Record<string, string[]>;

/** The one tip this app session has shown (null = none yet). */
let sessionTip: string | null = null;

/** For tests: start a fresh app session. */
export function resetTipSession(): void {
  sessionTip = null;
}

async function markSeen(person: string, id: string): Promise<void> {
  const seen = (await load<Seen>(KEYS.whatsNew)) ?? {};
  await save(KEYS.whatsNew, { ...seen, [person]: [...(seen[person] ?? []), id] });
}

/**
 * The tip to show now for `id` on this screen, or null: announced, applies
 * to this person, not seen, and no other tip shown this session. Once it
 * shows it is marked seen, and stays up until `dismiss`.
 */
export function useFeatureTip(id: string, items: FeatureNews[] = WHATS_NEW): { item: FeatureNews; dismiss: () => void } | null {
  const { farm, viewAs } = useOwner();
  const item = items.find((i) => i.id === id);
  const person = farm && !viewAs && item?.announce && item.applies(farm) ? `owner:${farm.id}` : null;
  const [showing, setShowing] = useState(false);

  useEffect(() => {
    if (!person || sessionTip !== null) return;
    let live = true;
    void load<Seen>(KEYS.whatsNew).then((seen) => {
      if (!live || sessionTip !== null || seen?.[person]?.includes(id)) return;
      sessionTip = id;
      setShowing(true);
      void markSeen(person, id);
    });
    return () => {
      live = false;
    };
  }, [person, id]);

  return showing && item ? { item, dismiss: () => setShowing(false) } : null;
}
