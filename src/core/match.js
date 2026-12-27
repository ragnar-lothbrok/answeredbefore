// Finds past answers for a new question and says why each one was picked.
import { tokenize, parseSynonyms, clean, words, stem } from './text.js';
import { findTraps, quantities, sameQuantity, splitScope } from './traps.js';
import { monthsBetween } from './dates.js';

export const STRONG = 0.6;
export const POSSIBLE = 0.42;
const RELATED = 0.55;
const TYPO = 0.85;
const TRAP_PENALTY = 0.12;

export function editDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before = []; let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i]; let best = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, before[j - 2] + 1);
      row.push(v); if (v < best) best = v;
    }
    if (best > max) return max + 1;
    before = prev; prev = row;
  }
  return prev[b.length];
}

/** entries: [{ id, question, answer, comment, date, unclearDate, source }] */
export function createMatcher(entries, synonymSource) {
  const synonyms = parseSynonyms(synonymSource);
  const docs = entries.map((e) => tokenize(e.question, synonyms));
  const postings = new Map();
  docs.forEach((tokens, i) => tokens.forEach((t) => {
    if (!postings.has(t.key)) postings.set(t.key, []);
    postings.get(t.key).push(i);
  }));
  const total = Math.max(entries.length, 1);
  // Rare words count for more, common ones for less (inverse document frequency, kept between 0.5 and 1.5).
  const rarity = (key) => 0.5 + Math.log(1 + total / (1 + (postings.get(key)?.length || 0))) / Math.log(1 + total);
  const rarities = new Map([...postings.keys()].map((key) => [key, rarity(key)]));
  const weight = (t) => t.base * (rarities.get(t.key) ?? rarity(t.key));
  docs.forEach((tokens) => tokens.forEach((t) => { t.weight = weight(t); }));
  const docWeight = docs.map((tokens) => tokens.reduce((s, t) => s + weight(t), 0));

  // Words we know: everything in the library and in the synonym list. Only other words are checked for typos.
  const known = new Set(entries.flatMap((e) => words(e.question).map(stem)));
  for (const phrase of synonyms.phrases.keys()) for (const w of phrase.split(' ')) known.add(w);
  const targets = [...known].filter((w) => w.length >= 5 && !/\d/.test(w));
  const corrections = new Map();
  function correct(word) {
    if (word.length < 5 || /\d/.test(word) || known.has(word)) return word;
    if (!corrections.has(word)) {
      const max = word.length >= 8 ? 2 : 1;
      let best = word; let least = max + 1;
      for (const w of targets) if (w[0] === word[0]) { const d = editDistance(word, w, max); if (d < least) { least = d; best = w; } }
      corrections.set(word, best);
    }
    return corrections.get(word);
  }

  function similarKeys({ key, slip }) {
    const out = [];
    if (postings.has(key)) out.push([key, slip ? TYPO : 1, slip ? 'spelling' : 'same']);
    for (const k of synonyms.near.get(key) || []) if (postings.has(k)) out.push([k, RELATED, 'related']);
    return out;
  }

  function search(question, { limit = 5, exclude = -1, min = 0 } = {}) {
    const tokens = tokenize(question, synonyms, correct);
    const queryWeight = tokens.reduce((s, t) => s + weight(t), 0);
    if (!queryWeight) return [];
    const hits = new Map();
    for (const t of tokens) {
      for (const [key, sim, how] of similarKeys(t)) for (const i of postings.get(key)) {
        if (i === exclude) continue;
        if (!hits.has(i)) hits.set(i, { q: new Map(), d: new Map() });
        const h = hits.get(i);
        if ((h.q.get(t.key)?.sim || 0) < sim) h.q.set(t.key, { token: t, key, sim, how });
        if ((h.d.get(key) || 0) < sim) h.d.set(key, sim);
      }
    }
    for (const t of tokens) t.weight = weight(t);
    const rough = [];
    for (const [i, h] of hits) {
      let q = 0; for (const m of h.q.values()) q += m.token.weight * m.sim;
      if ((2 * q) / (queryWeight + q) < min) continue; // even a perfect other half would not reach the limit
      let d = 0; for (const t of docs[i]) d += t.weight * (h.d.get(t.key) || 0);
      const a = q / queryWeight; const b = d / docWeight[i];
      const score = a + b > 0 ? (2 * a * b) / (a + b) : 0;
      if (score > 0 && score >= min) rough.push({ i, h, score });
    }
    rough.sort((x, y) => y.score - x.score);
    return rough.slice(0, Math.max(limit * 4, 20)).map(({ i, h, score }) => {
      const entry = entries[i];
      const traps = findTraps(question, entry.question);
      return {
        entry,
        index: i,
        score,
        traps,
        rank: score - (traps.length ? TRAP_PENALTY : 0),
        matched: [...h.q.values()].map((m) => ({
          text: m.token.text, how: m.how, with: docs[i].find((t) => t.key === m.key).text,
        })),
        keyNew: tokens.filter((t) => t.base === 1 && !h.q.has(t.key)).map((t) => t.text),
        keyPast: docs[i].filter((t) => t.base === 1 && !h.d.has(t.key)).map((t) => t.text),
        onlyNew: tokens.filter((t) => !h.q.has(t.key)).map((t) => t.text),
        onlyPast: docs[i].filter((t) => !h.d.has(t.key)).map((t) => t.text),
      };
    }).sort((x, y) => y.rank - x.rank || (y.entry.date || '').localeCompare(x.entry.date || '')).slice(0, limit * 3);
  }

  return { entries, search, problems: synonyms.problems };
}

// ---------- comparing past answers ----------
export function polarity(entry) {
  for (const raw of [entry.answer, entry.comment]) {
    const s = clean(raw);
    if (/^(?:n\/?a\b|not applicable)/.test(s)) return 'not applicable';
    if (/^(?:partial|partly|planned|in progress|not yet|on (?:the |our )?roadmap)/.test(s)) return 'partly or planned';
    if (/^(?:no\b(?! (?:later|more|less|fewer))|n$|false$|none\b|never\b|(?:we|this|that|it) (?:do|does|is|are|have|has) not\b|we (?:currently )?do not\b|not (?:currently|supported|available)\b|non compliant)/.test(s)) return 'no';
    if (/^(?:yes\b|y$|true$|compliant\b|fully\b|correct\b|we do\b|always\b)/.test(s)) return 'yes';
  }
  return '';
}

export function contradiction(a, b) {
  const pa = polarity(a); const pb = polarity(b);
  if (pa && pb && pa !== pb) return `one says "${pa}", the other "${pb}"`;
  const qa = quantities(`${a.answer} . ${a.comment || ''}`); const qb = quantities(`${b.answer} . ${b.comment || ''}`);
  for (const kind of new Set(qa.map((q) => q.kind))) {
    const xs = qa.filter((q) => q.kind === kind); const ys = qb.filter((q) => q.kind === kind);
    if (ys.length && !xs.some((x) => ys.some((y) => sameQuantity(x, y)))) return `one says ${xs[0].text}, the other ${ys[0].text}`;
  }
  return '';
}

const SAME_QUESTION = 0.8;
const answerKey = (e) => clean(`${e.answer} | ${e.comment || ''}`);

/** All pairs of past answers that disagree on what looks like the same question. */
export function findConflicts(matcher) {
  const seen = new Set(); const out = [];
  matcher.entries.forEach((entry, i) => {
    for (const hit of matcher.search(entry.question, { limit: 8, exclude: i, min: SAME_QUESTION })) {
      if (hit.traps.length) continue;
      const pair = i < hit.index ? `${i}-${hit.index}` : `${hit.index}-${i}`;
      if (seen.has(pair)) continue;
      seen.add(pair);
      const why = contradiction(entry, hit.entry);
      if (why) out.push({ a: entry, b: hit.entry, why });
    }
  });
  return out;
}

const POINTER = /\b(?:see|refer to|as (?:above|before|per)|same as|as stated|as described|as noted)\b.{0,40}\b(?:above|below|before|previous|question|answer|row|section|item|q ?\d|\d+\.\d+)|^(?:see |as )?(?:above|below)\.?$|^(?:tbd|tbc|to be (?:confirmed|decided|completed)|pending|\?+|-+)\.?$|^same as (?:above|before)/i;

export function answerNotes(entry, { now, maxMonths, watch = [], conflicts = [] }) {
  const notes = [];
  const text = `${entry.answer}\n${entry.comment || ''}`;
  if (POINTER.test(entry.answer.trim()) || POINTER.test((entry.comment || '').trim())) {
    notes.push({ kind: 'pointer', why: 'This answer points somewhere else or was never finished' });
  }
  if (!entry.date) notes.push({ kind: 'undated', why: 'No date, so its age is unknown' });
  else if (entry.date > now) notes.push({ kind: 'undated', why: `The date ${entry.date} is in the future, so its age is unknown` });
  else if (maxMonths > 0 && monthsBetween(entry.date, now) >= maxMonths) {
    const n = monthsBetween(entry.date, now);
    notes.push({ kind: 'old', why: `${n} month${n === 1 ? '' : 's'} old, past your limit of ${maxMonths}` });
  }
  if (entry.unclearDate) notes.push({ kind: 'unclear', why: `Day and month order was unclear, read as ${entry.date}` });
  const lower = text.toLowerCase();
  for (const w of watch) if (w && lower.includes(w.toLowerCase())) notes.push({ kind: 'watch', why: `Contains "${w}", which is on your watch list` });
  for (const c of conflicts) {
    if (c.a !== entry && c.b !== entry) continue;
    const other = c.a === entry ? c.b : c.a;
    notes.push({ kind: 'conflict', why: `Another past answer disagrees: ${c.why}`, other });
  }
  return notes;
}

// These stop an answer from being placed in the box. Old or undated answers are marked but still offered.
const HOLD = new Set(['pointer', 'conflict', 'watch', 'words']);

/**
 * Status is one of:
 *  ready   strong match, nothing suspicious. The answer is offered as a draft.
 *  check   a match with a trap, a contradiction or a weaker score. Shown, never drafted.
 *  none    nothing similar enough.
 */
export function suggest(matcher, question, options) {
  const conflictsOf = options.conflictIndex || new Map();
  const merged = new Map();
  for (const hit of matcher.search(question, { limit: 6, min: POSSIBLE })) {
    const key = `${clean(hit.entry.question)}|${answerKey(hit.entry)}`;
    if (merged.has(key)) {
      const kept = merged.get(key);
      kept.alsoIn.push(hit.entry);
      if ((hit.entry.date || '') > (kept.entry.date || '')) { kept.alsoIn[kept.alsoIn.length - 1] = kept.entry; kept.entry = hit.entry; }
    } else merged.set(key, { ...hit, alsoIn: [] });
  }
  const suggestions = [...merged.values()].slice(0, 5);
  for (const s of suggestions) {
    s.notes = answerNotes(s.entry, { ...options, conflicts: conflictsOf.get(s.entry) || [] });
    // "MFA for VPN" and "MFA for email" share most words but are different questions.
    if (s.keyNew.length && s.keyPast.length && !s.traps.some((t) => t.kind === 'opposite')) {
      s.notes.unshift({ kind: 'words', why: `Key words differ: "${s.keyNew.join(', ')}" in the new question, "${s.keyPast.join(', ')}" in the past one` });
    }
  }
  const top = suggestions[0];
  let status = 'none';
  if (top) status = top.score >= STRONG && !top.traps.length && !top.notes.some((n) => HOLD.has(n.kind)) ? 'ready' : 'check';
  const parts = status === 'ready' ? null : twoParts(matcher, question, options, conflictsOf);
  return parts ? { status: 'check', suggestions, parts } : { status, suggestions };
}

/**
 * For a question that covers two scopes, looks for a clean past answer to each part.
 * All parts must be found, or nothing is returned. The result is shown, never drafted.
 */
function twoParts(matcher, question, options, conflictsOf) {
  const split = splitScope(question);
  if (!split) return null;
  const parts = [];
  for (const { term, question: narrowed } of split) {
    const hit = matcher.search(narrowed, { limit: 3, min: STRONG })[0];
    if (!hit || hit.traps.length || (hit.keyNew.length && hit.keyPast.length)) return null;
    hit.notes = answerNotes(hit.entry, { ...options, conflicts: conflictsOf.get(hit.entry) || [] });
    if (hit.notes.some((n) => HOLD.has(n.kind))) return null;
    parts.push({ term, ...hit, alsoIn: [] });
  }
  return new Set(parts.map((p) => p.index)).size === parts.length ? parts : null;
}

export function indexConflicts(conflicts) {
  const map = new Map();
  for (const c of conflicts) for (const e of [c.a, c.b]) {
    if (!map.has(e)) map.set(e, []);
    map.get(e).push(c);
  }
  return map;
}
