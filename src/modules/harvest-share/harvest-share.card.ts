import { MAX_INPUT_PIXELS, photoFormat } from '../uploads/photo-sizes.service';
import { DISPLAY, SANS, useCardFonts } from './fonts';
import { MONTHS, changePct, kgLabel, rangeLabel, type ShareFacts, type Story } from './harvest-share.logic';

/*
 * The share card: an SVG drawn from the facts and Claude's words, turned
 * into a PNG with sharp (fonts carried in the code, none from the system).
 * 1080 px wide (a phone screen's width on WhatsApp and Instagram), as tall
 * as its content.
 */

export const WIDTH = 1080;
const PAD = 72;
const INNER = WIDTH - PAD * 2;

const C = {
  green: '#1E6A3A',
  greenDark: '#154D2A',
  greenLight: '#23774A',
  cream: '#F7F3E8',
  paper: '#FFFDF7',
  soil: '#9A6A3A',
  gold: '#E2C98E',
  ink: '#22302A',
  mute: '#5E6B63',
  track: '#E7E0CC',
  bar: '#9DBFA6',
  line: '#E4DCC6',
};

export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Cut to `max` characters with "…". */
export function clip(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Lines of at most `perLine` characters, broken between words, at most
 * `maxLines` (the last one clipped). A rough measure: the card's fonts
 * average about half an em a character.
 */
export function wrap(text: string, perLine: number, maxLines: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (next.length <= perLine || !line) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines.map((l) => clip(l, perLine));
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = clip(`${kept[maxLines - 1]} ${lines[maxLines]}`, perLine);
  return kept.map((l) => clip(l, perLine));
}

/** Characters that fit `width` at `size` px (average glyph ≈ `em` of the size). */
function fits(width: number, size: number, em = 0.5): number {
  return Math.floor(width / (size * em));
}

function text(x: number, y: number, s: string, o: { size: number; fill: string; weight?: number; family?: string; anchor?: string; spacing?: number }): string {
  return `<text x="${x}" y="${y}" font-family="${o.family ?? SANS}" font-size="${o.size}" font-weight="${o.weight ?? 400}" fill="${o.fill}"${o.anchor ? ` text-anchor="${o.anchor}"` : ''}${o.spacing ? ` letter-spacing="${o.spacing}"` : ''}>${esc(s)}</text>`;
}

/** A month bar's label: "Oct", with the year on the first bar and where it changes ("Jan '26"). */
function monthLabel(ym: string, i: number, all: { ym: string }[]): string {
  const name = MONTHS[Number(ym.slice(5, 7)) - 1];
  const showYear = all.length > 1 && (i === 0 || ym.slice(0, 4) !== all[i - 1].ym.slice(0, 4)) && all[0].ym.slice(0, 4) !== all[all.length - 1].ym.slice(0, 4);
  return showYear ? `${name} '${ym.slice(2, 4)}` : name;
}

export interface CardInput {
  facts: ShareFacts;
  story: Story;
  /** The farm day it was made (`YYYY-MM-DD`). */
  madeOn: string;
  /** Claude wrote the words (the footer says so). */
  ai: boolean;
  /** Photos drawn under the headline (at most 3): an image address (a `data:` JPEG) and a caption. */
  photos?: CardPhoto[];
}

export interface CardPhoto {
  href: string;
  caption: string;
}

const PHOTO_GAP = 24;
/** Each photo's size on the card for `n` photos side by side: one wide, two or three narrower. */
export function photoSlot(n: number): { width: number; height: number } {
  const width = Math.floor((INNER - PHOTO_GAP * (n - 1)) / n);
  return { width, height: n === 1 ? 560 : n === 2 ? 440 : 340 };
}

/** The card as SVG, and its height. */
export function cardSvg({ facts: f, story, madeOn, ai, photos = [] }: CardInput): { svg: string; height: number } {
  const out: string[] = [];
  const clips: string[] = [];
  // ── Green band: farm, title, dates.
  const BAND = 300;
  out.push(`<rect width="${WIDTH}" height="${BAND}" fill="url(#band)"/>`);
  out.push(`<circle cx="${WIDTH - 60}" cy="20" r="230" fill="#FFFFFF" fill-opacity="0.05"/>`);
  out.push(`<circle cx="${WIDTH - 10}" cy="250" r="140" fill="#FFFFFF" fill-opacity="0.05"/>`);
  out.push(text(PAD, 100, clip(f.farm.toUpperCase(), 40), { size: 26, weight: 700, fill: C.gold, spacing: 5 }));
  out.push(text(PAD, 186, clip(story.title, 30), { size: 72, family: DISPLAY, fill: C.cream }));
  out.push(text(PAD, 246, rangeLabel(f.from, f.to), { size: 34, fill: '#BFD3C2' }));

  // ── Total, count, change.
  let y = BAND + 150;
  out.push(
    `<text x="${PAD}" y="${y}" fill="${C.green}"><tspan font-family="${DISPLAY}" font-size="128">${esc(kgLabel(f.weightKg).replace(' kg', ''))}</tspan><tspan font-family="${SANS}" font-weight="700" font-size="48" dx="14">kg</tspan></text>`,
  );
  y += 58;
  out.push(text(PAD, y, `${f.count} harvest${f.count === 1 ? '' : 's'} · ${f.crops.length} crop${f.crops.length === 1 ? '' : 's'} · ${f.days} day${f.days === 1 ? '' : 's'}`, { size: 32, fill: C.mute }));
  const change = changePct(f);
  if (change !== null) {
    const label = `${change > 0 ? '+' : change < 0 ? '−' : ''}${Math.abs(change)}% vs previous ${f.days} days`;
    const w = Math.round(label.length * 13.2) + 40;
    out.push(`<rect x="${WIDTH - PAD - w}" y="${BAND + 46}" width="${w}" height="52" rx="26" fill="${change >= 0 ? '#E3EFE5' : '#F3E6D6'}"/>`);
    out.push(text(WIDTH - PAD - w / 2, BAND + 81, label, { size: 26, weight: 700, fill: change >= 0 ? C.green : C.soil, anchor: 'middle' }));
  }

  // ── Headline.
  y += 76;
  for (const line of wrap(story.headline, fits(INNER, 42, 0.5), 2)) {
    out.push(text(PAD, y, line, { size: 42, weight: 700, fill: C.ink }));
    y += 54;
  }

  // ── Photos, side by side, each with its caption.
  if (photos.length) {
    y += 6;
    const slot = photoSlot(photos.length);
    photos.forEach((p, i) => {
      const x = PAD + i * (slot.width + PHOTO_GAP);
      clips.push(`<clipPath id="photo${i}"><rect x="${x}" y="${y}" width="${slot.width}" height="${slot.height}" rx="22"/></clipPath>`);
      out.push(`<rect x="${x}" y="${y}" width="${slot.width}" height="${slot.height}" rx="22" fill="${C.track}"/>`);
      out.push(`<image href="${esc(p.href)}" x="${x}" y="${y}" width="${slot.width}" height="${slot.height}" preserveAspectRatio="xMidYMid slice" clip-path="url(#photo${i})"/>`);
      out.push(text(x + 4, y + slot.height + 38, clip(p.caption, fits(slot.width, 24, 0.5)), { size: 24, fill: C.mute }));
    });
    y += slot.height + 84;
  }

  // ── Top crops.
  const chart = f.months.length > 1;
  const rows = f.crops.slice(0, chart ? 5 : 8);
  y += 36;
  out.push(`<line x1="${PAD}" y1="${y - 40}" x2="${WIDTH - PAD}" y2="${y - 40}" stroke="${C.line}" stroke-width="2"/>`);
  out.push(text(PAD, y, 'TOP CROPS', { size: 24, weight: 700, fill: C.soil, spacing: 4 }));
  y += 52;
  const topKg = rows[0]?.weightKg || 1;
  for (const c of rows) {
    out.push(
      `<text x="${PAD}" y="${y}" font-family="${SANS}" fill="${C.ink}"><tspan font-size="34" font-weight="700">${esc(clip(c.name, 22))}</tspan>${c.localName ? `<tspan font-size="30" fill="${C.mute}" dx="14">${esc(clip(c.localName, 16))}</tspan>` : ''}</text>`,
    );
    out.push(text(WIDTH - PAD, y, `${kgLabel(c.weightKg)}  ·  ${Math.round(c.share * 100)}%`, { size: 30, weight: 700, fill: C.ink, anchor: 'end' }));
    out.push(`<rect x="${PAD}" y="${y + 16}" width="${INNER}" height="12" rx="6" fill="${C.track}"/>`);
    out.push(`<rect x="${PAD}" y="${y + 16}" width="${Math.max(12, Math.round((INNER * c.weightKg) / topKg))}" height="12" rx="6" fill="${c.inSeason ? C.green : C.bar}"/>`);
    y += 76;
  }
  if (rows.some((c) => c.inSeason)) {
    out.push(`<rect x="${PAD}" y="${y - 22}" width="28" height="12" rx="6" fill="${C.green}"/>`);
    out.push(text(PAD + 40, y - 10, 'In its best months', { size: 24, fill: C.mute }));
    y += 24;
  }
  if (f.crops.length > rows.length) {
    out.push(text(PAD, y + 4, `+ ${f.crops.length - rows.length} more crop${f.crops.length - rows.length === 1 ? '' : 's'}`, { size: 26, fill: C.mute }));
    y += 36;
  }

  // ── By month.
  if (chart) {
    y += 44;
    out.push(`<line x1="${PAD}" y1="${y - 40}" x2="${WIDTH - PAD}" y2="${y - 40}" stroke="${C.line}" stroke-width="2"/>`);
    out.push(text(PAD, y, 'BY MONTH', { size: 24, weight: 700, fill: C.soil, spacing: 4 }));
    const H = 170;
    const top = y + 56;
    const n = f.months.length;
    const gap = n > 8 ? 14 : 24;
    const bw = (INNER - gap * (n - 1)) / n;
    const maxKg = Math.max(...f.months.map((m) => m.weightKg)) || 1;
    const peak = f.months.findIndex((m) => m.weightKg === maxKg);
    f.months.forEach((m, i) => {
      const x = PAD + i * (bw + gap);
      const h = m.weightKg > 0 ? Math.max(6, Math.round((H * m.weightKg) / maxKg)) : 3;
      out.push(`<rect x="${x.toFixed(1)}" y="${top + H - h}" width="${bw.toFixed(1)}" height="${h}" rx="${Math.min(10, bw / 4).toFixed(1)}" fill="${i === peak ? C.green : C.bar}"/>`);
      if (i === peak) out.push(text(x + bw / 2, top + H - h - 12, kgLabel(m.weightKg), { size: 24, weight: 700, fill: C.green, anchor: 'middle' }));
      out.push(text(x + bw / 2, top + H + 36, monthLabel(m.ym, i, f.months), { size: n > 8 ? 20 : 24, fill: C.mute, anchor: 'middle' }));
    });
    y = top + H + 60;
  }

  // ── Highlights.
  if (story.highlights.length) {
    y += 34;
    const boxTop = y - 10;
    const lines: string[] = [];
    let hy = y + 46;
    for (const h of story.highlights) {
      const parts = wrap(h, fits(INNER - 100, 30, 0.47), 2);
      lines.push(`<circle cx="${PAD + 36}" cy="${hy - 10}" r="7" fill="${C.green}"/>`);
      for (const p of parts) {
        lines.push(text(PAD + 60, hy, p, { size: 30, fill: C.ink }));
        hy += 40;
      }
      hy += 14;
    }
    const boxH = hy - boxTop - 10;
    out.push(`<rect x="${PAD}" y="${boxTop}" width="${INNER}" height="${boxH}" rx="24" fill="${C.paper}" stroke="${C.line}" stroke-width="2"/>`);
    out.push(...lines);
    y = boxTop + boxH;
  }

  // ── Footer.
  y += 56;
  const FOOT = 96;
  out.push(`<rect y="${y}" width="${WIDTH}" height="${FOOT}" fill="${C.green}"/>`);
  out.push(text(PAD, y + 58, clip(`${f.farm} · harvest records`, 40), { size: 26, weight: 700, fill: C.cream }));
  out.push(text(WIDTH - PAD, y + 58, `${ai ? 'Summary written with AI · ' : ''}${rangeLabel(madeOn, madeOn)}`, { size: 24, fill: '#BFD3C2', anchor: 'end' }));
  const height = y + FOOT;

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}">`,
    `<defs><linearGradient id="band" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${C.greenLight}"/><stop offset="0.55" stop-color="${C.green}"/><stop offset="1" stop-color="${C.greenDark}"/></linearGradient>${clips.join('')}</defs>`,
    `<rect width="${WIDTH}" height="${height}" fill="${C.cream}"/>`,
    ...out,
    '</svg>',
  ].join('\n');
  return { svg, height };
}

/**
 * The card as a PNG. `images` are photo files (from our own storage); each
 * is checked to be a photo and read first (one that can't be read is left
 * out), then cut to its place on the card and drawn as a JPEG.
 */
export async function renderCard(input: CardInput, images: { image: Buffer; caption: string }[] = []): Promise<Buffer> {
  useCardFonts();
  const { default: sharp } = await import('sharp');
  const read: { pixels: Buffer; caption: string }[] = [];
  for (const p of images.filter((i) => photoFormat(i.image)).slice(0, 3)) {
    try {
      const pixels = await sharp(p.image, { failOn: 'none', limitInputPixels: MAX_INPUT_PIXELS }).rotate().resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true }).png().toBuffer();
      read.push({ pixels, caption: p.caption });
    } catch {
      // Left out: the card is still worth sharing without it.
    }
  }
  const slot = photoSlot(read.length);
  const photos: CardPhoto[] = await Promise.all(
    read.map(async (p) => {
      const jpeg = await sharp(p.pixels).resize({ width: slot.width, height: slot.height, fit: 'cover' }).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
      return { href: `data:image/jpeg;base64,${jpeg.toString('base64')}`, caption: p.caption };
    }),
  );
  return sharp(Buffer.from(cardSvg({ ...input, photos }).svg)).png({ compressionLevel: 9 }).toBuffer();
}
