import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatcher, suggest, findConflicts, indexConflicts, contradiction, polarity, editDistance } from '../src/core/match.js';
import { findTraps, quantities } from '../src/core/traps.js';
import { parseSynonyms, tokenize } from '../src/core/text.js';
import { DEFAULT_SYNONYMS } from '../src/core/synonyms.js';
import { measure } from '../eval/run.mjs';
import { tune, heldOut } from '../eval/pairs.mjs';
import { entry } from './helpers.mjs';

const base = [
  entry('Is multi-factor authentication required for email access?', 'Yes'),
  entry('Is customer data encrypted at rest?', 'Yes, AES-256'),
  entry('Do you hold cyber insurance?', 'Yes'),
  entry('How often are backups taken?', 'Every hour'),
];
const options = { now: '2026-12-01', maxMonths: 12 };
const ask = (q, entries = base, more = {}) => {
  const m = createMatcher(entries, DEFAULT_SYNONYMS);
  return suggest(m, q, { ...options, conflictIndex: indexConflicts(findConflicts(m)), ...more });
};
const kinds = (a, b) => findTraps(a, b).map((t) => t.kind);

test('a reworded question finds the past answer and explains the match', () => {
  const r = ask('Is MFA required for email access?');
  assert.equal(r.status, 'ready');
  const top = r.suggestions[0];
  assert.equal(top.entry, base[0]);
  assert.ok(top.matched.some((m) => m.text === 'mfa' && m.with === 'multi factor authentication' && m.how === 'same'));
  assert.ok(top.score > 0.9);
});
test('a spelling slip still matches and is shown as one', () => {
  const r = ask('Do you hold cyber insurence?');
  assert.equal(r.suggestions[0].entry, base[2]);
  assert.ok(r.suggestions[0].matched.some((m) => m.how === 'spelling'));
  assert.equal(editDistance('backup', 'bakcup', 2), 1);
});
test('an unrelated question gets nothing', () => {
  assert.equal(ask('Which web browsers does the product support?').status, 'none');
  assert.equal(ask('???').status, 'none');
  assert.equal(ask('Is MFA on?', []).status, 'none');
});
test('one swapped key word stops the draft', () => {
  const r = ask('Is multi-factor authentication required for VPN access?');
  assert.equal(r.status, 'check');
  assert.ok(r.suggestions[0].notes.some((n) => n.kind === 'words' && /vpn/.test(n.why) && /email/.test(n.why)));
});
test('the synonym list can be edited, and bad lines are reported', () => {
  const s = parseSynonyms('pam = privileged access management\n# note\nsso ~ saml\nbroken line\na = b ~ c');
  assert.deepEqual(s.problems.map((p) => p.line), [4, 5]);
  assert.equal(tokenize('Do you use PAM?', s)[0].key, tokenize('privileged access management', s)[0].key);
  const e = [entry('Do you use privileged access management?', 'Yes')];
  assert.equal(suggest(createMatcher(e, ''), 'Do you use PAM?', options).status, 'none');
  assert.equal(suggest(createMatcher(e, 'pam = privileged access management'), 'Do you use PAM?', options).status, 'ready');
});

test('trap: questions that mean the opposite', () => {
  assert.deepEqual(kinds('Is data encrypted?', 'Is data not encrypted?'), ['opposite']);
  assert.deepEqual(kinds('Is data stored unencrypted?', 'Is data stored encrypted?'), ['opposite']);
  assert.deepEqual(kinds('Are shared accounts allowed?', 'Are shared accounts prohibited?'), ['opposite']);
  assert.deepEqual(kinds("Don't you log access?", 'Do you log access?'), ['opposite']);
  assert.deepEqual(kinds('Are shared accounts not allowed?', 'Are shared accounts prohibited?'), []);
  assert.deepEqual(kinds('Is data encrypted? If not, explain why.', 'Is data encrypted?'), []);
});
test('trap: different numbers, but not the same number written another way', () => {
  assert.deepEqual(kinds('Notify within 24 hours?', 'Notify within 72 hours?'), ['number']);
  assert.deepEqual(kinds('Notify within three days?', 'Notify within 72 hours?'), []);
  assert.deepEqual(kinds('Are keys rotated annually?', 'Are keys rotated every 12 months?'), []);
  assert.deepEqual(kinds('Are keys rotated quarterly?', 'Are keys rotated yearly?'), ['number']);
  assert.deepEqual(kinds('SOC 2 Type II report?', 'SOC 2 Type 2 report?'), []);
  assert.deepEqual(kinds('SOC 2 Type 1 report?', 'SOC 2 Type 2 report?'), ['number']);
  assert.deepEqual(kinds('Do you support TLS 1.3?', 'Do you support TLS 1.2?'), ['number']);
  assert.deepEqual(kinds('Certified to ISO 27001:2022?', 'Certified to ISO/IEC 27001?'), []);
  assert.deepEqual(kinds('4.2 Do you log access?', '12) Do you log access?'), []);
  assert.deepEqual(kinds('How often are keys rotated?', 'Are keys rotated annually?'), []);
  assert.deepEqual(kinds('Is a fix due in 5 business days?', 'Is a fix due in 5 days?'), ['number']);
  assert.equal(quantities('99.9% uptime')[0].value, 99.9);
});
test('trap: different scope', () => {
  assert.deepEqual(kinds('Is data encrypted at rest and in transit?', 'Is data encrypted at rest?'), ['scope']);
  assert.deepEqual(kinds('Do contractors sign an NDA?', 'Do employees sign an NDA?'), ['scope']);
  assert.deepEqual(kinds('Do contractors sign an NDA?', 'Do you have an NDA signed?'), ['scope']);
  assert.deepEqual(kinds('Do staff sign an NDA?', 'Do employees sign an NDA?'), []);
  assert.deepEqual(kinds('Is MFA needed in production?', 'Is MFA needed in staging?'), ['scope']);
  assert.deepEqual(kinds('Is customer data excluded from training models?', 'Is customer data used for training models?'), ['scope']);
});
test('a trap is never offered as a draft, and a clean match is preferred over it', () => {
  const lib = [entry('Will you notify us of a breach within 72 hours?', 'Yes'), entry('Will you notify us of a breach within 24 hours?', 'No')];
  assert.equal(ask('Will you notify us of a breach within 48 hours?', lib).status, 'check');
  assert.equal(ask('Will you notify us of a breach within 24 hours?', lib).suggestions[0].entry, lib[1]);
});

test('past answers that disagree are found and hold back the draft', () => {
  const lib = [entry('How long do you keep customer data?', '30 days'), entry('How long is customer data kept?', '90 days', { source: { file: 'b.csv', sheet: 'b', row: 3 } }), entry('Do you use a WAF?', 'Yes'), entry('Do you use a web application firewall?', 'No')];
  const c = findConflicts(createMatcher(lib, DEFAULT_SYNONYMS));
  assert.equal(c.length, 2);
  const r = ask('How long do you keep customer data?', lib);
  assert.equal(r.status, 'check');
  assert.ok(r.suggestions[0].notes.some((n) => n.kind === 'conflict' && /30 days.*90 days|90 days.*30 days/.test(n.why)));
});
test('different wording of the same answer is not a conflict', () => {
  assert.equal(contradiction(entry('q', 'Yes, every 24 hours'), entry('q', 'Yes. We do it daily.')), '');
  assert.equal(contradiction(entry('q', 'Yes', { comment: 'TLS 1.2' }), entry('q', 'Yes', { comment: 'TLS 1.2 and TLS 1.3' })), '');
  assert.equal(polarity(entry('q', 'No later than 5 days')), '');
  assert.equal(polarity(entry('q', 'We do not do this')), 'no');
  assert.equal(polarity(entry('q', 'N/A')), 'not applicable');
});
test('the same answer in several files is shown once, with the newest date', () => {
  const lib = [entry('Do you use a WAF?', 'Yes', { date: '2025-01-01' }), entry('Do you use a WAF?', 'Yes', { date: '2026-08-01' })];
  const r = ask('Do you use a WAF?', lib);
  assert.equal(r.suggestions.length, 1);
  assert.equal(r.suggestions[0].entry.date, '2026-08-01');
  assert.equal(r.suggestions[0].alsoIn.length, 1);
});
test('age limit: old, undated and future dates are marked', () => {
  const notes = (date, months = 12) => ask('Do you use a WAF?', [entry('Do you use a WAF?', 'Yes', { date })], { maxMonths: months }).suggestions[0].notes.map((n) => n.kind);
  assert.deepEqual(notes('2025-12-01'), ['old']);
  assert.deepEqual(notes('2025-12-02'), []);
  assert.deepEqual(notes('2020-01-01', 0), []);
  assert.deepEqual(notes(null), ['undated']);
  assert.deepEqual(notes('2027-01-01'), ['undated']);
});
test('unfinished answers and watch words hold back the draft', () => {
  for (const a of ['See above', 'TBD', 'Same as question 4', 'Refer to section 3.1']) assert.equal(ask('Do you use a WAF?', [entry('Do you use a WAF?', a)]).status, 'check', a);
  const r = ask('Do you use a WAF?', [entry('Do you use a WAF?', 'Yes, as agreed with Quillmark')], { watch: ['quillmark'] });
  assert.equal(r.status, 'check');
  assert.equal(ask('Do you use a WAF?', [entry('Do you use a WAF?', 'Yes, see our trust page')]).status, 'ready');
});
test('5,000 past answers and 300 questions stay quick', () => {
  const nouns = ['server', 'laptop', 'database', 'network', 'office', 'backup', 'contract', 'token', 'mailbox', 'firewall'];
  const lib = Array.from({ length: 5000 }, (_, i) => entry(`Is the ${nouns[i % 10]} ${nouns[(i * 7) % 10]} item${i} reviewed by team${i % 97}?`, 'Yes'));
  // Processor time, not time on the clock, so a busy computer does not fail the test.
  const start = process.cpuUsage();
  const m = createMatcher(lib, DEFAULT_SYNONYMS);
  for (let i = 0; i < 300; i++) suggest(m, `Is the ${nouns[i % 10]} item${i} reviewed?`, options);
  const ms = process.cpuUsage(start).user / 1000;
  assert.ok(ms < 15000, `${ms} ms`);
});

test('measured quality matches the README', () => {
  const t = measure(tune); const h = measure(heldOut);
  assert.deepEqual([t.same.topRight, t.same.total, t.none.nothing, t.none.total, t.trap.flagged, t.trap.total], [26, 27, 11, 11, 14, 14]);
  assert.deepEqual([h.same.topRight, h.same.total, h.none.nothing, h.none.total, h.trap.flagged, h.trap.total], [20, 30, 11, 11, 15, 15]);
  assert.equal(t.same.wrongDraft + h.same.wrongDraft + t.trap.missed + h.trap.missed, 0);
});
