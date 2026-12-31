#!/usr/bin/env node
// Appends a hand-written batch to words.json, assigning consecutive dates.
//   node import-batch.mjs seed/batch-1.json [--start YYYY-MM-DD]
// Batch format: an array of [word, pos, pronunciation, meaning, example1, example2, example3]
// where pos is one of n, v, adj, adv. All-or-nothing: if any entry fails validation,
// nothing is written and every problem is listed.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { nextStartDate, todayUtc, toEntry, validateCandidate, validateList } from './lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const batchFile = args.find((a) => !a.startsWith('--'));
const startIdx = args.indexOf('--start');
const start = startIdx === -1 ? null : args[startIdx + 1];
const wordsFile = path.join(here, 'words.json');

const POS = { n: 'noun', v: 'verb', adj: 'adjective', adv: 'adverb' };

if (!batchFile) {
  console.error('Usage: node import-batch.mjs <batch.json> [--start YYYY-MM-DD]');
  process.exit(1);
}

const words = JSON.parse(fs.readFileSync(wordsFile, 'utf8'));
const rows = JSON.parse(fs.readFileSync(path.resolve(batchFile), 'utf8'));
const seen = new Set(words.map((w) => w.word.toLowerCase()));
let date = words.length === 0 && start ? start : nextStartDate(words, todayUtc());

const accepted = [];
const failures = [];
for (const row of rows) {
  const [word, pos, pronunciation, meaning, ...examples] = row;
  const candidate = { word, partOfSpeech: POS[pos], pronunciation, meaning, examples };
  const problems = validateCandidate(candidate, seen);
  if (problems.length > 0) {
    failures.push(`${word}: ${problems.join('; ')}`);
    continue;
  }
  seen.add(word.trim().toLowerCase());
  accepted.push({ candidate, date });
  const [y, m, d] = date.split('-').map(Number);
  date = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

if (failures.length > 0) {
  console.error(`${failures.length} entr${failures.length === 1 ? 'y' : 'ies'} rejected; nothing written:`);
  failures.forEach((f) => console.error(' -', f));
  process.exit(1);
}

accepted.forEach(({ candidate, date: d }) => words.push(toEntry(candidate, d)));
const problems = validateList(words);
if (problems.length > 0) {
  console.error('Resulting list is invalid; nothing written:');
  problems.slice(0, 20).forEach((p) => console.error(' -', p));
  process.exit(1);
}
fs.writeFileSync(wordsFile, JSON.stringify(words, null, 2) + '\n');
console.log(`Added ${accepted.length}. Total ${words.length}. Last date ${words[words.length - 1].date}.`);
