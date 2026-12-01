import createIconSet from '@expo/vector-icons/createIconSet';
import glyphs from './iconGlyphs.json';

/**
 * The app's icons: Material Community icons, but only the ~120 the app and
 * React Native Paper use (a 14 KB font instead of 1.3 MB, and no 270 KB name
 * list in the JavaScript). Run `node scripts/icons.mjs` after using a new icon;
 * test/iconGlyphs.test.ts says which one is missing.
 */
export const FarmIcons = createIconSet(glyphs, 'farm-icons', require('../../assets/fonts/FarmIcons.ttf'));

export type IconName = keyof typeof glyphs;

/** React Native Paper reads the default export (see metro.config.js). */
export default FarmIcons;
