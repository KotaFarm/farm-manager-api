// Builds the app's own small icon font: only the Material Community icons
// the app (and React Native Paper inside it) actually names.
// The full set is a 1.3 MB font plus a 270 KB name list in the JS bundle.
//
//   node scripts/icons.mjs     (needs Python fonttools: pip install fonttools)
//
// Writes src/components/iconGlyphs.json and assets/fonts/FarmIcons.ttf.
// test/iconGlyphs.test.ts fails if a screen names an icon that isn't included,
// so run this again after adding an icon.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const vendor = join(root, 'node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons');
const full = JSON.parse(readFileSync(join(vendor, 'glyphmaps/MaterialCommunityIcons.json'), 'utf8'));

function files(dir, ext) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p, ext) : ext.test(name) ? [p] : [];
  });
}

/** Every quoted string in the files that is an icon name. */
export function iconNames(paths, glyphs) {
  const found = new Set();
  for (const p of paths) {
    for (const m of readFileSync(p, 'utf8').matchAll(/['"`]([a-z0-9][a-z0-9-]*)['"`]/g)) {
      if (m[1] in glyphs) found.add(m[1]);
    }
  }
  return [...found].sort();
}

const used = iconNames(
  [...files(join(root, 'src'), /\.tsx?$/), ...files(join(root, 'node_modules/react-native-paper/lib/module/components'), /\.js$/)],
  full,
);
const map = Object.fromEntries(used.map((n) => [n, full[n]]));
writeFileSync(join(root, 'src/components/iconGlyphs.json'), JSON.stringify(map, null, 0) + '\n');

mkdirSync(join(root, 'assets/fonts'), { recursive: true });
execFileSync('pyftsubset', [
  join(vendor, 'Fonts/MaterialCommunityIcons.ttf'),
  `--unicodes=${used.map((n) => full[n].toString(16)).join(',')}`,
  `--output-file=${join(root, 'assets/fonts/FarmIcons.ttf')}`,
  '--no-hinting',
  '--desubroutinize',
  '--layout-features=',
]);
console.log(`${used.length} icons → assets/fonts/FarmIcons.ttf`);
