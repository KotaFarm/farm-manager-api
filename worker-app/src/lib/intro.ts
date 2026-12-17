import { useEffect, useState } from 'react';
import type { IconName } from '../components/FarmIcons';
import { farmCan } from './permissions';
import { KEYS, load, save } from './storage';
import type { MemberFarm } from './types';

/**
 * The short intro shown once, right after someone signs in for the first
 * time on this phone (Gagan, Dec 2026: "keep it very short"): three cards
 * for their role, with Skip. Only a sign-in starts it (`introAfterSignIn`),
 * so people who were already signed in when this version arrived never see
 * it, and each person (`owner:<farmId>` / `worker:<id>`) sees it once.
 */
export type IntroKind = 'owner' | 'worker';

export interface IntroState {
  /** Set by a sign-in; the intro shows for whoever is signed in now, unless they have seen it. */
  pending: IntroKind | null;
  /** Everyone who finished or skipped it on this phone. */
  seen: string[];
}

export interface IntroSlide {
  icon: IconName;
  title: string;
  body: string;
  /** A big picture instead of the icon (worker cards: emoji, Unicode 13 or older). */
  picture?: string;
  /** Hindi title and text (worker cards; 🔊 reads them aloud). */
  titleHi?: string;
  bodyHi?: string;
}

const EMPTY: IntroState = { pending: null, seen: [] };
let current: IntroState = EMPTY;
const listeners = new Set<(state: IntroState) => void>();

async function read(): Promise<IntroState> {
  const saved = await load<IntroState>(KEYS.intro);
  return saved && Array.isArray(saved.seen) ? saved : EMPTY;
}

async function write(next: IntroState): Promise<void> {
  current = next;
  await save(KEYS.intro, next);
  listeners.forEach((l) => l(next));
}

/** Call after a real sign-in (PIN, Google, a new farm): the intro shows unless this person has seen it. */
export async function introAfterSignIn(kind: IntroKind): Promise<void> {
  const state = await read();
  await write({ ...state, pending: kind });
}

/** Finished or skipped: never show it to `who` again on this phone. */
export async function finishIntro(who: string): Promise<void> {
  const state = await read();
  const seen = state.seen.includes(who) ? state.seen : [...state.seen, who];
  await write({ pending: null, seen });
}

/** The saved intro state, kept up to date when a sign-in or a finish changes it. */
export function useIntroState(): IntroState {
  const [state, setState] = useState<IntroState>(current);
  useEffect(() => {
    listeners.add(setState);
    void read().then((s) => {
      current = s;
      setState(s);
    });
    return () => {
      listeners.delete(setState);
    };
  }, []);
  return state;
}

/** Workers: adding work, photos, and what happens with no signal. English and Hindi. */
export const WORKER_SLIDES: IntroSlide[] = [
  {
    icon: 'shovel',
    picture: '🌱',
    title: 'Add your work',
    titleHi: 'अपना काम जोड़ें',
    body: 'Tap “Add work”, pick the work, the field and the hours, then Save. “Same as yesterday” fills it in one tap.',
    bodyHi: '“काम जोड़ें” दबाएँ, काम, खेत और घंटे चुनें, फिर सेव करें। “कल जैसा” एक बार में भर देता है।',
  },
  {
    icon: 'camera',
    picture: '📷',
    title: 'Send photos',
    titleHi: 'फ़ोटो भेजें',
    body: '“Photo update” sends a photo of the field or plants. For a harvest, take a photo of the scale.',
    bodyHi: '“फोटो भेजें” से खेत या पौधों की फ़ोटो भेजें। फ़सल के लिए तराज़ू की फ़ोटो लें।',
  },
  {
    icon: 'cloud-off-outline',
    picture: '📶',
    title: 'No signal? No problem',
    titleHi: 'नेटवर्क नहीं? कोई बात नहीं',
    body: 'Entries wait on your phone and send when there is signal. “Sent ✓” means the owner has it. Tap ✏️ to fix an entry for 24 hours.',
    bodyHi: 'एंट्री फ़ोन में रहती है और नेटवर्क आने पर भेजी जाती है। “भेज दिया ✓” मतलब मालिक तक पहुँच गई। 24 घंटे तक ✏️ दबाकर सुधारें।',
  },
];

/**
 * Owner-side cards, chosen by what the role can do (never by role name):
 * Today, adding (or looking, for a Viewer), and More. An Admin, who has
 * no field or sales, gets Workers, Hours and More instead.
 */
export function ownerSlides(farm: MemberFarm): IntroSlide[] {
  const more: IntroSlide = farmCan(farm, 'setup:write')
    ? {
        icon: 'menu',
        title: 'Setup is under More',
        body: 'Workers, People & roles, crops, fields and reports are under More. Start by adding your workers: they sign in with the farm code and a PIN, or their Gmail.',
      }
    : {
        icon: 'menu',
        title: 'Everything else is under More',
        body: 'Reports, crops, your account and Sign out are under More.',
      };
  if (!farmCan(farm, 'field:read') && !farmCan(farm, 'sales:read')) {
    return [
      { icon: 'account-group', title: 'Workers', body: 'Add workers, set their PINs and see who is active on the Workers tab.' },
      { icon: 'clock-outline', title: 'Hours', body: 'Everyone’s hours by day, worker or work type are on the Hours tab.' },
      more,
    ];
  }
  const adds = farmCan(farm, 'field:write') || farmCan(farm, 'sales:write');
  return [
    {
      icon: 'home',
      title: 'Today on the farm',
      body: 'Who worked, what was harvested and sold today, and the latest photos. Pull down to refresh.',
    },
    adds
      ? {
          icon: 'plus-circle',
          title: 'Add in one tap',
          body: '“+ Add” saves work, harvests, sales and photo updates, even with no signal. The Harvest and Sales tabs list every entry: tap one to see it.',
        }
      : {
          icon: 'eye',
          title: 'Look around',
          body: 'Harvest, Sales and Field show every entry and photo. Your role can look but not change anything.',
        },
    more,
  ];
}
