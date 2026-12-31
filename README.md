# Vocab content pipeline

Generates, validates and tops up `words.json`, the word-of-the-day list the app will read.
Standalone: it has its own `package.json` and can later move into its own public repo.

## Files

| File | Purpose |
|---|---|
| `words.json` | The word list. One entry per day, consecutive dates, no gaps. |
| `generate.mjs` | Asks Claude for new words and appends them until the list runs `--days` ahead of today. |
| `prompt.mjs` | The prompt. Edit this to change style, difficulty or topics. |
| `lib.mjs` | Validation, date and runway logic (no network). |
| `check.mjs` | Validates the file and fails if fewer than N days remain. For CI alerts. |
| `import-batch.mjs` | Adds a hand-written batch (array of `[word, pos, ipa, meaning, ex1, ex2, ex3]`) with the same validation, all-or-nothing. |
| `lib.test.mjs` | Unit tests (`npm test`). |
| `reminder-add-more-words.ics` | Calendar reminder (2027-10-24) to add more words. Import it into your calendar. |

## Entry shape

```json
{
  "id": "w-2027-01-05",
  "date": "2027-01-05",
  "word": "ephemeral",
  "pronunciation": "/ɪˈfem.ər.əl/",
  "partOfSpeech": "adjective",
  "meaning": "Lasting for only a very short time before disappearing.",
  "examples": ["...", "...", "..."]
}
```

## Setup

```bash
cd content
npm install
```

Sign in so the SDK can find credentials. Either:

```bash
ant auth login          # or set ANTHROPIC_API_KEY
```

(`ant` is the Anthropic CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart)

## Usage

```bash
npm run generate -- --dry-run        # show the plan and the prompt, no API call, no cost
npm run generate                     # top up to 30 days ahead
npm run generate -- --days 365       # build a longer runway (see "First batch" below)
npm run check -- --min-runway 14     # validate and fail if under 14 days remain
npm test
```

Options: `--days N` (target runway), `--batch N` (words per request, default 10), `--model ID`, `--file PATH`, `--start YYYY-MM-DD` (first date, only for an empty file).
The model defaults to `claude-opus-5-6`; set `WORDS_MODEL` or pass `--model` to change it.

## How it works

1. Loads `words.json` and validates it. It stops if the file is already broken.
2. Works out the runway (days between today and the last word) and how many words are needed.
3. Requests batches from Claude as structured JSON, passing every word already used so it avoids repeats. It asks for a few spares per batch.
4. Validates each candidate: single-word headword, IPA-style pronunciation, a valid part of speech, a 10-200 character definition that doesn't repeat the word, and exactly three distinct examples that each use the word. Rejected entries are logged and skipped.
5. Assigns the dates itself (the day after the current last word), so a rerun never creates gaps or duplicates.
6. Saves after every batch, so a failure part-way keeps the work done so far. It gives up after 3 failed batches and exits non-zero.

## First batch (do this once, by hand)

Generate an initial run (for example `--days 90`), then **read it**. The checks catch format problems, not factual errors. Look for wrong definitions, wrong pronunciations, awkward examples and anything inappropriate. Edit or delete bad entries directly in `words.json`. If you delete one, the dates must stay consecutive, so replace it rather than removing it. `npm run check` will tell you if a gap appears.

## Current state

`words.json` holds 365 hand-written words, 2026-12-28 to 2027-12-27, imported with `import-batch.mjs`. No API key was needed. It runs out on **2027-12-27**; the reminder file is set for 2027-10-24, about 64 days before.

Balance to watch when adding more: the first year is adjective-heavy (about 59%) with very few adverbs. Aim for more nouns, verbs and adverbs next time.

## Known limits

- The validator cannot verify that a definition or pronunciation is *correct*. Plan on a quick skim of each new batch (a pull request makes this easy once it runs in CI).
- Refusals are not retried with a fallback model. A refused or malformed batch counts as a failed batch and the run exits non-zero, so it is noticed rather than silently skipped.
- "Today" is UTC. The app uses device-local dates, so the runway can be off by a day in either direction. Keep a comfortable margin.
- Cost: a batch of 10 words is a few thousand output tokens, so a month of words costs cents on the default model.
