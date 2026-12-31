// Pure helpers: dates, validation and runway. No network access, so they are unit-testable.

export const PARTS_OF_SPEECH = ['noun', 'verb', 'adjective', 'adverb'];

/** Returns today's date as YYYY-MM-DD in UTC. */
export const todayUtc = () => new Date().toISOString().slice(0, 10);

/** Adds `days` to a YYYY-MM-DD string and returns a YYYY-MM-DD string (UTC, no DST issues). */
export const addDays = (dateStr, days) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

/** Whole days from `a` to `b` (positive when b is later). */
export const daysBetween = (a, b) => {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000);
};

/** True for a real calendar date written as YYYY-MM-DD. */
export const isValidDate = (s) =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && addDays(s, 0) === s;

/**
 * How many days ahead of `today` the list is already filled.
 * 0 means the list ends today; negative means it ran out.
 */
export const runwayDays = (words, today) => {
  if (words.length === 0) return -1;
  const last = words.reduce((max, w) => (w.date > max ? w.date : max), words[0].date);
  return daysBetween(today, last);
};

/** First date a newly generated word should get: the day after the list ends, or `today` when empty. */
export const nextStartDate = (words, today) => {
  if (words.length === 0) return today;
  const last = words.reduce((max, w) => (w.date > max ? w.date : max), words[0].date);
  return addDays(last, 1);
};

/**
 * Checks one word as the model returned it (before a date or id is attached).
 * Returns a list of problems; an empty list means the entry is acceptable.
 *
 * @param entry   { word, pronunciation, partOfSpeech, meaning, examples }
 * @param seen    Set of already-used words, lowercased.
 */
export const validateCandidate = (entry, seen = new Set()) => {
  const problems = [];
  const word = typeof entry.word === 'string' ? entry.word.trim() : '';

  if (!/^[A-Za-z][A-Za-z'-]{1,29}$/.test(word)) {
    problems.push('word must be a single token of 2-30 letters (hyphen/apostrophe allowed)');
  }
  if (seen.has(word.toLowerCase())) problems.push('duplicate word');

  const pron = typeof entry.pronunciation === 'string' ? entry.pronunciation.trim() : '';
  if (!/^\/[^/\s][^/]{0,38}\/$/.test(pron)) {
    problems.push('pronunciation must look like /ˈwɜːd/ (slashes, no spaces, under 40 chars)');
  }

  if (!PARTS_OF_SPEECH.includes(entry.partOfSpeech)) {
    problems.push(`partOfSpeech must be one of ${PARTS_OF_SPEECH.join(', ')}`);
  }

  const meaning = typeof entry.meaning === 'string' ? entry.meaning.trim() : '';
  if (meaning.length < 10 || meaning.length > 200) problems.push('meaning must be 10-200 characters');
  if (word && meaning.toLowerCase().includes(word.toLowerCase())) {
    problems.push('meaning repeats the word (circular definition)');
  }

  if (!Array.isArray(entry.examples) || entry.examples.length !== 3) {
    problems.push('exactly 3 examples are required');
  } else {
    // A stem match lets "ephemeral" pass in "ephemerality"; short words must match whole.
    const stem = word.toLowerCase().slice(0, Math.max(4, word.length - 3));
    entry.examples.forEach((ex, i) => {
      const s = typeof ex === 'string' ? ex.trim() : '';
      if (s.length < 20 || s.length > 220) problems.push(`example ${i + 1} must be 20-220 characters`);
      if (stem.length >= 4 && !s.toLowerCase().includes(stem)) {
        problems.push(`example ${i + 1} does not use the word`);
      }
    });
    if (new Set(entry.examples.map((e) => String(e).trim().toLowerCase())).size !== 3) {
      problems.push('examples must be distinct');
    }
  }
  return problems;
};

/** Turns an accepted candidate into the stored entry shape. */
export const toEntry = (candidate, date) => ({
  id: `w-${date}`,
  date,
  word: candidate.word.trim().toLowerCase(),
  pronunciation: candidate.pronunciation.trim(),
  partOfSpeech: candidate.partOfSpeech,
  meaning: candidate.meaning.trim(),
  examples: candidate.examples.map((e) => e.trim()),
});

/**
 * Validates a whole words list: shape, unique and consecutive dates, unique words.
 * Returns a list of problems.
 */
export const validateList = (words) => {
  const problems = [];
  if (!Array.isArray(words)) return ['words.json must be an array'];
  const seenWords = new Set();
  const seenDates = new Set();
  let prev = null;
  words.forEach((w, i) => {
    const label = `#${i + 1} (${w?.word ?? '?'}, ${w?.date ?? '?'})`;
    if (!isValidDate(w.date)) problems.push(`${label}: invalid date`);
    if (w.id !== `w-${w.date}`) problems.push(`${label}: id should be w-${w.date}`);
    if (seenDates.has(w.date)) problems.push(`${label}: duplicate date`);
    seenDates.add(w.date);
    if (prev && isValidDate(w.date) && daysBetween(prev, w.date) !== 1) {
      problems.push(`${label}: gap or disorder after ${prev}`);
    }
    prev = w.date;
    const { word, ...rest } = w;
    const issues = validateCandidate({ word, ...rest }, seenWords).filter(
      (p) => !p.startsWith('duplicate')
    );
    if (seenWords.has(String(word).toLowerCase())) issues.push('duplicate word');
    seenWords.add(String(word).toLowerCase());
    issues.forEach((p) => problems.push(`${label}: ${p}`));
  });
  return problems;
};
