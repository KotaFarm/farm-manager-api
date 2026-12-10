import * as Speech from 'expo-speech';
import { useEffect, useState } from 'react';
import { getLang } from './lang';

/**
 * Read aloud (Gagan, Dec 2026: many workers can't read well). Worker screens
 * have a 🔊 that reads the screen in Hindi and one beside each question;
 * saving says "सेव हो गया". It uses the phone's own Hindi voice (Android's
 * and iOS's text-to-speech, or the browser's on the web app): free, no
 * server, works with no signal on most phones. A phone with no Hindi voice
 * shows no 🔊 at all, and neither does one set to English.
 */

/** Hindi, a little slower than normal: clearer for people new to phones. */
export const SPEAK_RATE = 0.9;
export const HINDI = 'hi-IN';
/** How long to wait for the browser to list its voices before giving up. */
export const VOICES_WAIT_MS = 1500;

let found: Promise<boolean> | null = null;

/** Whether this phone has a Hindi voice (asked once). */
export function hasHindiVoice(): Promise<boolean> {
  found ??= Promise.race([
    Speech.getAvailableVoicesAsync().then(
      (voices) => voices.some((v) => /^hi([-_]|$)/i.test(v.language)),
      () => false,
    ),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), VOICES_WAIT_MS)),
  ]);
  return found;
}

/** Tests: ask the phone again. */
export function resetSpeech(): void {
  found = null;
}

/** True once this phone is known to speak Hindi and isn't set to English. */
export function useCanSpeak(): boolean {
  const [can, setCan] = useState(false);
  useEffect(() => {
    let live = true;
    void hasHindiVoice().then((yes) => {
      if (live) setCan(yes);
    });
    return () => {
      live = false;
    };
  }, []);
  return can && getLang() !== 'en';
}

/** Say something in Hindi, cutting off whatever was being said. `onDone` runs when it ends or is stopped. */
export function say(text: string, onDone?: () => void): void {
  void Speech.stop();
  Speech.speak(text, { language: HINDI, rate: SPEAK_RATE, onDone, onStopped: onDone, onError: onDone });
}

/** Stop talking. */
export function stopSpeaking(): void {
  void Speech.stop();
}

/** "सेव हो गया" after a save, on phones that can speak Hindi. */
export async function saySaved(): Promise<void> {
  if (getLang() !== 'en' && (await hasHindiVoice())) say('सेव हो गया');
}

/** What the big 🔊 in the header reads on each worker screen. */
export const SCREEN_HELP = {
  home: (name: string, hours: number) =>
    `नमस्ते ${name}। आज ${hours} घंटे का काम। काम लिखने के लिए, काम जोड़ें दबाएँ। तुड़ाई के लिए, तुड़ाई जोड़ें दबाएँ। फोटो भेजने के लिए, फोटो भेजें दबाएँ।`,
  work: 'काम जोड़ें। क्या काम किया? तस्वीर वाला बटन दबाएँ। फिर खेत चुनें। फिर कितने लोग और कितने घंटे। कुछ बताना हो तो, बोलकर बताएँ दबाएँ। आखिर में सेव करें दबाएँ।',
  harvest:
    'तुड़ाई जोड़ें। कौन सी फसल? फसल का बटन दबाएँ। फिर वज़न किलो में लिखें। तराज़ू की फोटो लें। कुछ बताना हो तो, बोलकर बताएँ दबाएँ। आखिर में सेव करें दबाएँ।',
  photo: 'फोटो भेजें। फोटो लें दबाएँ। चाहें तो खेत चुनें। कुछ बताना हो तो, बोलकर बताएँ दबाएँ। फिर भेजें दबाएँ।',
} as const;
