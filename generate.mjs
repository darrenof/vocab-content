#!/usr/bin/env node
// Tops up words.json so it runs at least --days days ahead of today.
//
//   node generate.mjs                  # top up to 30 days ahead
//   node generate.mjs --days 365       # build a year (do this in several runs, then review)
//   node generate.mjs --dry-run        # show the plan and the prompt, make no API call
//
// Credentials: the Anthropic SDK reads ANTHROPIC_API_KEY, or a sign-in made with `ant auth login`.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { SYSTEM_PROMPT, buildUserPrompt } from './prompt.mjs';
import {
  PARTS_OF_SPEECH,
  addDays,
  nextStartDate,
  runwayDays,
  todayUtc,
  toEntry,
  validateCandidate,
  validateList,
} from './lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? fallback : args[i + 1];
};
const DAYS = Number(flag('days', '30'));
const BATCH = Number(flag('batch', '10'));
const FILE = path.resolve(flag('file', path.join(here, 'words.json')));
const MODEL = flag('model', process.env.WORDS_MODEL || 'claude-opus-5-6');
const START = flag('start', null);
const DRY_RUN = args.includes('--dry-run');
const MAX_FAILED_BATCHES = 3;

// No min/max constraints here on purpose: structured outputs accept a limited
// JSON Schema subset, so ranges and lengths are enforced by validateCandidate().
const BatchSchema = z.object({
  words: z.array(
    z.object({
      word: z.string(),
      pronunciation: z.string(),
      partOfSpeech: z.enum(PARTS_OF_SPEECH),
      meaning: z.string(),
      examples: z.array(z.string()),
    })
  ),
});

const load = () => (fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : []);
const save = (words) => fs.writeFileSync(FILE, JSON.stringify(words, null, 2) + '\n');

/** Requests one batch and returns the candidates the model proposed. */
const requestBatch = async (client, count, avoid) => {
  // Ask for a few spares so rejected entries don't force another round trip.
  const ask = count + Math.max(2, Math.ceil(count * 0.3));
  const response = await client.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: buildUserPrompt(ask, avoid) }],
    output_config: { format: zodOutputFormat(BatchSchema) },
  });
  if (response.stop_reason !== 'end_turn') {
    throw new Error(`no usable output (stop_reason: ${response.stop_reason})`);
  }
  if (!response.parsed_output) throw new Error('empty response');
  return { candidates: response.parsed_output.words, usage: response.usage };
};

const main = async () => {
  const words = load();
  const listProblems = validateList(words);
  if (listProblems.length > 0) {
    console.error('words.json has problems; fix these first:');
    listProblems.slice(0, 20).forEach((p) => console.error(' -', p));
    process.exit(1);
  }

  const today = todayUtc();
  const runway = runwayDays(words, today);
  const startDate = words.length === 0 && START ? START : nextStartDate(words, today);
  // Runway is -1 for an empty list, so an empty file gets DAYS + 1 words (today through today + DAYS).
  const needed = Math.max(0, DAYS - runway);

  console.log(`Model: ${MODEL}`);
  console.log(`Today (UTC): ${today}. Words in file: ${words.length}. Runway: ${runway} day(s). Target: ${DAYS}.`);
  if (needed === 0) {
    console.log('Runway already meets the target. Nothing to do.');
    return;
  }
  console.log(`Need ${needed} new word(s), starting at ${startDate}.`);

  if (DRY_RUN) {
    console.log('\n--- DRY RUN: no API call made. Prompt for the first batch: ---\n');
    console.log('[system]\n' + SYSTEM_PROMPT + '\n');
    console.log('[user]\n' + buildUserPrompt(Math.min(BATCH, needed), words.map((w) => w.word)));
    return;
  }

  const client = new Anthropic();
  const seen = new Set(words.map((w) => w.word.toLowerCase()));
  let added = 0;
  let failedBatches = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let nextDate = startDate;

  while (added < needed && failedBatches < MAX_FAILED_BATCHES) {
    const want = Math.min(BATCH, needed - added);
    let result;
    try {
      result = await requestBatch(client, want, [...seen]);
    } catch (err) {
      failedBatches += 1;
      console.error(`Batch failed (${failedBatches}/${MAX_FAILED_BATCHES}):`, err instanceof Error ? err.message : err);
      continue;
    }
    inputTokens += result.usage.input_tokens;
    outputTokens += result.usage.output_tokens;

    let accepted = 0;
    for (const candidate of result.candidates) {
      if (accepted >= want) break;
      const problems = validateCandidate(candidate, seen);
      if (problems.length > 0) {
        console.warn(`  rejected "${candidate.word}": ${problems.join('; ')}`);
        continue;
      }
      words.push(toEntry(candidate, nextDate));
      seen.add(candidate.word.trim().toLowerCase());
      nextDate = addDays(nextDate, 1);
      accepted += 1;
    }
    added += accepted;
    if (accepted === 0) failedBatches += 1;
    // Save after every batch so a later failure doesn't lose work.
    save(words);
    console.log(`  batch done: +${accepted} (total added ${added}/${needed})`);
  }

  console.log(`\nAdded ${added} word(s). Tokens: ${inputTokens} in, ${outputTokens} out.`);
  const finalRunway = runwayDays(words, today);
  console.log(`New runway: ${finalRunway} day(s).`);
  if (added < needed) {
    console.error(`Only added ${added} of ${needed}. Run again, or check the errors above.`);
    process.exit(1);
  }
};

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
