import full from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/MaterialCommunityIcons.json';
import subset from '../src/components/iconGlyphs.json';

// No Node types in this app: describe the few fs calls used here.
const { readFileSync, readdirSync, statSync } = jest.requireActual<{
  readFileSync(path: string, encoding: 'utf8'): string;
  readdirSync(path: string): string[];
  statSync(path: string): { isDirectory(): boolean };
}>('fs');
const join = (...parts: string[]) => parts.join('/');
const root = jest.requireActual<{ cwd(): string }>('process').cwd();

function files(dir: string, ext: RegExp): string[] {
  return readdirSync(dir).flatMap((name: string) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p, ext) : ext.test(name) ? [p] : [];
  });
}

/** Quoted words in the app that are data, not icon names (expense categories; the Best months screen's `grid` layout), though an icon has the same name. */
const NOT_ICONS = new Set(['fuel', 'tools', 'grid']);

function iconNames(paths: string[]): string[] {
  const found = new Set<string>();
  for (const p of paths) {
    for (const m of readFileSync(p, 'utf8').matchAll(/['"`]([a-z0-9][a-z0-9-]*)['"`]/g)) {
      if (m[1] in full && !NOT_ICONS.has(m[1])) found.add(m[1]);
    }
  }
  return [...found];
}

// The app ships a small icon font (scripts/icons.mjs). An icon name used in a
// screen, or inside React Native Paper, but missing from it would show as "?".
describe('icon font', () => {
  it.each([
    ['the app', files(join(root, 'src'), /\.tsx?$/)],
    ['React Native Paper', files(join(root, 'node_modules/react-native-paper/lib/module/components'), /\.js$/)],
  ])('has every icon %s names (run `node scripts/icons.mjs` if not)', (_who, paths) => {
    const missing = iconNames(paths).filter((n) => !(n in subset));
    expect(missing).toEqual([]);
  });

  it('keeps the real Material Community code points', () => {
    for (const [name, code] of Object.entries(subset)) expect(code).toBe((full as Record<string, number>)[name]);
  });
});
