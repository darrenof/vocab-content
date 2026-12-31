import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays, daysBetween, isValidDate, nextStartDate, runwayDays, toEntry, validateCandidate, validateList,
} from './lib.mjs';

const good = {
  word: 'ephemeral',
  pronunciation: '/ɪˈfem.ər.əl/',
  partOfSpeech: 'adjective',
  meaning: 'Lasting for only a very short time before disappearing.',
  examples: [
    'Fashions are ephemeral; what is popular today may be forgotten tomorrow.',
    'The beauty of a sunset is ephemeral, fading within minutes.',
    'He enjoyed the ephemeral thrill of his first rollercoaster ride.',
  ],
};

test('date helpers handle month, year and leap boundaries', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(addDays('2027-02-28', 1), '2027-03-01');
  assert.equal(daysBetween('2026-12-28', '2027-01-27'), 30);
  assert.ok(isValidDate('2026-02-28'));
  assert.ok(!isValidDate('2026-02-30'));
  assert.ok(!isValidDate('2026-2-3'));
});

test('a good candidate passes', () => {
  assert.deepEqual(validateCandidate(good), []);
});

test('rejects duplicates, bad pronunciation, wrong example count and unused word', () => {
  assert.ok(validateCandidate(good, new Set(['ephemeral'])).includes('duplicate word'));
  assert.ok(validateCandidate({ ...good, pronunciation: 'ih-FEM-er-ul' }).length > 0);
  assert.ok(validateCandidate({ ...good, examples: good.examples.slice(0, 2) }).length > 0);
  const unused = { ...good, examples: [good.examples[0], good.examples[1], 'This sentence never mentions the target at all.'] };
  assert.ok(validateCandidate(unused).some((p) => p.includes('does not use the word')));
});

test('rejects circular definitions and multi-word headwords', () => {
  assert.ok(validateCandidate({ ...good, meaning: 'Something that is ephemeral in nature, briefly.' }).some((p) => p.includes('circular')));
  assert.ok(validateCandidate({ ...good, word: 'ad hoc' }).length > 0);
});

test('inflected forms satisfy the example check', () => {
  const c = { ...good, word: 'obfuscate', meaning: 'To make something deliberately unclear or hard to understand.',
    examples: ['The report obfuscates the real costs behind jargon and footnotes.', 'Politicians often obfuscated their answers during the debate.', 'Stop obfuscating and tell us plainly what happened.'] };
  assert.deepEqual(validateCandidate(c), []);
});

test('runway and next start date', () => {
  assert.equal(runwayDays([], '2026-12-28'), -1);
  assert.equal(nextStartDate([], '2026-12-28'), '2026-12-28');
  const list = [toEntry(good, '2026-12-28'), toEntry({ ...good, word: 'lucid' }, '2026-12-29')];
  assert.equal(runwayDays(list, '2026-12-28'), 1);
  assert.equal(nextStartDate(list, '2026-12-28'), '2026-12-30');
});

test('validateList flags date gaps, duplicate words and bad ids', () => {
  const a = toEntry(good, '2026-12-28');
  const b = toEntry({ ...good, word: 'lucid', meaning: 'Expressed clearly and easy to understand.',
    examples: ['Her lucid explanation made the topic easy to grasp quickly.', 'A lucid moment broke through his confusion that evening.', 'The author writes in lucid, direct prose throughout.'] }, '2026-12-29');
  assert.deepEqual(validateList([a, b]), []);
  assert.ok(validateList([a, { ...b, date: '2026-12-31', id: 'w-2026-12-31' }]).some((p) => p.includes('gap')));
  assert.ok(validateList([a, { ...b, word: 'ephemeral' }]).some((p) => p.includes('duplicate word')));
  assert.ok(validateList([a, { ...b, id: 'wrong' }]).some((p) => p.includes('id should be')));
});
