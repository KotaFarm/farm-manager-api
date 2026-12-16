import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { FRAUNCES_DISPLAY, MUKTA_BOLD, MUKTA_REGULAR } from './fonts.data';

/*
 * The share card's fonts, carried inside the code so the serverless API
 * never depends on fonts installed on the machine (Vercel's has none) or on
 * a file being copied next to the build. Drawn by sharp (librsvg + Pango):
 * resvg was tried first and misplaces Hindi vowel signs (टमाटर came out wrong). Licence: FONTS-OFL.txt.
 *
 * Made from Google Fonts' files (github.com/google/fonts, ofl/mukta and
 * ofl/fraunces) with fonttools:
 *   pyftsubset Mukta-<Regular|Bold>.ttf --layout-features='*' --no-hinting \
 *     --unicodes="U+0020-007E,U+00A0-00FF,U+2013-2014,U+2018-201D,U+2022,U+2026,U+20B9,U+2191,U+2193,U+0900-097F,U+1CD0-1CFF,U+200C-200D,U+25CC,U+A8E0-A8FF"
 *   fonttools varLib.instancer Fraunces[SOFT,WONK,opsz,wght].ttf wght=650 opsz=72 SOFT=50 WONK=0  (after a Latin subset)
 * then gzipped and base64'd into fonts.data.ts.
 */

/** Family names to use in the card's SVG. */
export const SANS = 'Mukta';
export const DISPLAY = 'Fraunces';

const FILES = { 'Mukta-Regular.ttf': MUKTA_REGULAR, 'Mukta-Bold.ttf': MUKTA_BOLD, 'Fraunces-Display.ttf': FRAUNCES_DISPLAY };

let ready: string | undefined;

/**
 * Unpacks the fonts once per server copy into the temp folder (the only
 * writable place on Vercel) with a fontconfig file that lists only them,
 * and points fontconfig at it (`FONTCONFIG_FILE`), so sharp's SVG text
 * (librsvg + Pango, which shapes Hindi correctly) finds exactly these.
 * Must run before the first SVG with text is drawn in this process.
 * Answers the folder.
 */
export function useCardFonts(dir = join(tmpdir(), 'kovana-card-fonts')): string {
  if (ready) return ready;
  mkdirSync(join(dir, 'cache'), { recursive: true });
  for (const [name, b64] of Object.entries(FILES)) writeFileSync(join(dir, name), gunzipSync(Buffer.from(b64, 'base64')));
  const conf = join(dir, 'fonts.conf');
  writeFileSync(
    conf,
    `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig><dir>${dir}</dir><cachedir>${join(dir, 'cache')}</cachedir></fontconfig>`,
  );
  process.env.FONTCONFIG_FILE = conf;
  ready = dir;
  return dir;
}
