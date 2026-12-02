/**
 * Puts the web app's public build settings into the env file `vercel pull`
 * wrote, before `vercel build`. Vercel never hands out "sensitive" values
 * (pull writes them empty), so without this the app is built pointing at
 * localhost and the smoke test refuses it.
 *
 *   PUBLIC_EXPO_PUBLIC_API_URL=https://… node scripts/ci/public-env.mjs .vercel/.env.production.local
 *
 * Each PUBLIC_<NAME> variable that has a value replaces <NAME> in the file
 * (or is added); empty ones leave the file as it is. These values are public
 * by design (they are in every copy of the app), but only names are printed.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

/** The file with every PUBLIC_<NAME>=value from `env` set as NAME. Returns the new text and the names set. */
export function withPublicValues(text, env) {
  const values = Object.entries(env)
    .filter(([k, v]) => k.startsWith('PUBLIC_') && v)
    .map(([k, v]) => [k.slice('PUBLIC_'.length), v]);
  const names = values.map(([name]) => name);
  const kept = text.split('\n').filter((line) => !names.some((name) => line.startsWith(`${name}=`)));
  while (kept.length && kept[kept.length - 1] === '') kept.pop();
  const lines = [...kept, ...values.map(([name, v]) => `${name}=${JSON.stringify(v)}`)];
  return { text: `${lines.join('\n')}\n`, names };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const file = process.argv[2];
  if (!file) {
    console.error('Usage: public-env.mjs <env file>');
    process.exit(2);
  }
  const before = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const { text, names } = withPublicValues(before, process.env);
  writeFileSync(file, text);
  console.log(names.length ? `Set for the build: ${names.join(', ')}` : 'No public values given; left as Vercel has them');
}
