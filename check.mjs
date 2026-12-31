#!/usr/bin/env node
// Validates words.json and reports how many days of words are left.
//   node check.mjs                    # report, fail only on invalid data
//   node check.mjs --min-runway 14    # also fail (exit 1) if fewer than 14 days remain
// Use this in CI so you get an alert before the app runs out of words.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runwayDays, todayUtc, validateList } from './lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? fallback : args[i + 1];
};
const file = path.resolve(flag('file', path.join(here, 'words.json')));
const minRunway = flag('min-runway', null);

const words = JSON.parse(fs.readFileSync(file, 'utf8'));
const problems = validateList(words);
const today = todayUtc();
const runway = runwayDays(words, today);

console.log(`${words.length} word(s). Today (UTC): ${today}. Runway: ${runway} day(s).`);

if (problems.length > 0) {
  console.error(`\n${problems.length} problem(s):`);
  problems.slice(0, 50).forEach((p) => console.error(' -', p));
  process.exit(1);
}
if (minRunway !== null && runway < Number(minRunway)) {
  console.error(`Runway ${runway} is below the minimum of ${minRunway} days. Add more words.`);
  process.exit(1);
}
console.log('OK');
