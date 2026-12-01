import { createContext, useContext } from 'react';

/** Worker screens: field-ready green, high contrast, big targets. */
export const colors = {
  primary: '#1E6A3A',
  primaryTint: '#E3F0E6',
  primaryDark: '#154D2A',
  ground: '#F4F6F1',
  surface: '#FFFFFF',
  text: '#17211A',
  muted: '#55605A',
  border: '#D9DFD6',
  warnBg: '#FCEFD9',
  warnText: '#6E4100',
  errorText: '#9B1C1C',
  onPrimary: '#FFFFFF',
  /** Mode label in the header. */
  badgeBg: '#154D2A',
  badgeText: '#E3F0E6',
  /** Page edges on screens wider than the app column (desktop browsers). */
  gutter: '#E4E9E0',
};

export type Palette = typeof colors;

/** Owner / Manager screens: deep indigo with an amber mode label, so nobody mistakes them for worker screens. */
export const ownerColors: Palette = {
  primary: '#2E3F7F',
  primaryTint: '#E7EAF6',
  primaryDark: '#1F2B5C',
  ground: '#F3F4F9',
  surface: '#FFFFFF',
  text: '#161B2E',
  muted: '#575E78',
  border: '#D7DBEA',
  warnBg: '#FCEFD9',
  warnText: '#6E4100',
  errorText: '#9B1C1C',
  onPrimary: '#FFFFFF',
  badgeBg: '#F2B53A',
  badgeText: '#2A1E00',
  gutter: '#E2E5F0',
};

export type Mode = 'worker' | 'owner';

export const palettes: Record<Mode, Palette> = { worker: colors, owner: ownerColors };

const ModeContext = createContext<Mode>('worker');

/** Set by <Screen mode="…">; shared components pick their colours from it. */
export const ModeProvider = ModeContext.Provider;

/** Which side of the app this screen is on. */
export function useMode(): Mode {
  return useContext(ModeContext);
}

export function usePalette(): Palette {
  return palettes[useContext(ModeContext)];
}

export const radius = { sm: 10, md: 12, lg: 14, pill: 999 };

/** Minimum touch target (px). */
export const TOUCH = 44;

/** Widest the app column gets on tablets and desktop browsers (px). */
export const MAX_WIDTH = 640;
