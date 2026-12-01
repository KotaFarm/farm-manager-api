/**
 * Fails CI when a migration could break the live app or lose data.
 *
 *   node scripts/ci/check-migrations.mjs [base-git-ref]
 *
 * 1. Migrations already in prisma/migrations must never change. With a base
 *    ref, any migration folder modified, renamed or deleted since it fails.
 * 2. New migrations must be additive (AGENTS.md rule 8): no DROP / RENAME /
 *    type changes / SET NOT NULL / TRUNCATE / DELETE, and no NOT NULL column
 *    without a DEFAULT (it fails on tables that already have rows).
 *
 * A migration that truly needs one of these (planned, with a backup) can opt
 * out with a line `-- allow-destructive: <reason>` in its migration.sql.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const DIR = 'prisma/migrations';
// Everything up to this one shipped before the check existed.
const BASELINE = '20261201030000_join_code_readable';

const RULES = [
  [/\bDROP\s+(TABLE|COLUMN|TYPE|SCHEMA|VIEW)\b/i, 'drops data or a type old code uses'],
  [/\bRENAME\b/i, 'renames something the running code still uses'],
  [/\bALTER\s+COLUMN\s+"?\w+"?\s+(SET\s+DATA\s+)?TYPE\b/i, 'changes a column type'],
  [/\bSET\s+NOT\s+NULL\b/i, 'makes a column required (old code may write NULL)'],
  [/\bTRUNCATE\b/i, 'deletes all rows'],
  [/\bDELETE\s+FROM\b/i, 'deletes rows'],
];

function stripComments(sql) {
  return sql.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '');
}

export function problemsIn(sql) {
  if (/^\s*--\s*allow-destructive:\s*\S/im.test(sql)) return [];
  const problems = [];
  const lines = stripComments(sql).split('\n');
  lines.forEach((line, i) => {
    for (const [re, why] of RULES) if (re.test(line)) problems.push(`line ${i + 1}: ${why}: ${line.trim()}`);
    if (/\bADD\s+COLUMN\b/i.test(line) && /\bNOT\s+NULL\b/i.test(line) && !/\bDEFAULT\b/i.test(line)) {
      problems.push(`line ${i + 1}: required column without a DEFAULT: ${line.trim()}`);
    }
  });
  return problems;
}

function changedOldMigrations(base) {
  try {
    execFileSync('git', ['cat-file', '-e', `${base}^{commit}`], { stdio: 'ignore' });
  } catch {
    console.warn(`Base ${base} not in history (force push?); skipping the "unchanged" check.`);
    return [];
  }
  const out = execFileSync('git', ['diff', '--name-status', '--diff-filter=MDR', base, 'HEAD', '--', DIR], {
    encoding: 'utf8',
  });
  return out.split('\n').filter(Boolean);
}

const errors = [];
const base = process.argv[2];
if (base && !/^0+$/.test(base)) {
  for (const line of changedOldMigrations(base)) errors.push(`Existing migration changed (add a new one instead): ${line}`);
}

for (const name of readdirSync(DIR).sort()) {
  const file = join(DIR, name, 'migration.sql');
  if (name <= BASELINE || !existsSync(file)) continue;
  for (const p of problemsIn(readFileSync(file, 'utf8'))) errors.push(`${name}: ${p}`);
}

if (errors.length) {
  console.error('Unsafe migrations:\n  ' + errors.join('\n  '));
  console.error('\nSee AGENTS.md rule 8. Opt out only with "-- allow-destructive: <reason>".');
  process.exit(1);
}
console.log('Migrations look additive and unchanged.');
