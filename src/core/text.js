// Turns a question into comparable tokens. No language model, just rules you can read.

const STOP = new Set(`a an the and or of to in on for by with from at as is are was were be been being do does did has have had
you your yours we our us they their them it its this that these those there here will would shall should can could may might must
what which who whom whose when where why how if so than then also any all each every some such please describe explain provide
list state confirm detail details indicate specify outline give tell name etc e g i.e e.g into onto over under within during about
via per both either own use used using make made take taken place currently whether other yes more most least between through
not no never without cannot nor neither often long quickly many much once twice against up out
one another different need needed get gets got soon still already always`.split(/\s+/));

// Words that turn up in most security questions, so they say little about what is being asked.
const WEAK = new Set(`company organisation organization process procedure policy system service information security data
formal formally document documented place control ensure perform maintain implement establish define requirement regular regularly
business appropriate relevant measure approach program programme application platform product solution support include exist
follow carry conduct type kind manage run hold enforce mandatory cover`.split(/\s+/).map((w) => stem(w)));

export function stem(word) {
  let s = word;
  if (s.length <= 3 || /\d/.test(s)) return s;
  if (s.endsWith('ies') && s.length > 4) s = s.slice(0, -3) + 'y';
  else if (/(ches|shes|xes|sses|zzes)$/.test(s)) s = s.slice(0, -2);
  else if (s.endsWith('s') && !/(ss|us|is)$/.test(s)) s = s.slice(0, -1);
  s = s.replace(/is(e|ed|ing|ation)$/, (m, e) => (s.length - m.length >= 4 ? 'iz' + e : m));
  if (s.endsWith('ly') && s.length > 5) s = s.slice(0, -2);
  if (/[ts]ion$/.test(s) && s.length > 5) s = s.slice(0, -3);
  else if (s.endsWith('ing') && s.length > 5) s = s.slice(0, -3);
  else if (s.endsWith('ed') && s.length > 4) s = s.slice(0, -2);
  s = s.replace(/ificat$/, 'ify').replace(/entat$/, 'ent').replace(/izat$/, 'iz');
  if (s.endsWith('ment') && s.length > 8) s = s.slice(0, -4);
  if (s.endsWith('e') && s.length > 3) s = s.slice(0, -1);
  if (/([^aeious])\1$/.test(s)) s = s.slice(0, -1);
  if (s.endsWith('y') && s.length > 3) s = s.slice(0, -1) + 'i';
  return s;
}

export function clean(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\bcan't\b/g, 'can not').replace(/\bcannot\b/g, 'can not').replace(/\bwon't\b/g, 'will not')
    .replace(/n't\b/g, ' not')
    .replace(/'s\b/g, '')
    // Leading numbering such as "4.2 ", "12) " or "Q7. "
    .replace(/^\s*(?:q(?:uestion)?\s*)?\d+(?:\.\d+)+[.)]?\s+/, '')
    .replace(/^\s*(?:q(?:uestion)?\s*)?\d+[.):]\s+/, '')
    .replace(/^\s*q\d+\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function words(text) {
  return clean(text)
    .replace(/(\d)\.(?=\d)/g, '$1\u0001')
    .replace(/[^\p{L}\p{N}\u0001]+/gu, ' ')
    .replace(/\u0001/g, '.')
    .trim()
    .split(' ')
    .filter(Boolean);
}

/**
 * One group per line. "=" joins words that mean the same. "~" joins words that are related:
 * those count for part of a match and are shown as related, not as the same thing.
 */
export function parseSynonyms(source) {
  const same = [];
  const related = [];
  const problems = [];
  String(source ?? '').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) return;
    const hasSame = line.includes('=');
    const hasRelated = line.includes('~');
    if (hasSame === hasRelated) {
      problems.push({ line: i + 1, text: raw.trim(), why: hasSame ? 'Use either = or ~ on one line, not both.' : 'No = or ~ found.' });
      return;
    }
    const parts = line.split(hasSame ? '=' : '~').map((p) => words(p).map(stem)).filter((p) => p.length);
    if (parts.length < 2) {
      problems.push({ line: i + 1, text: raw.trim(), why: 'A group needs at least two entries.' });
      return;
    }
    (hasSame ? same : related).push(parts);
  });

  // Phrases that share a group get one key, even when the groups are on different lines.
  const parent = new Map();
  const find = (x) => { while (parent.get(x) !== x) x = parent.get(x); return x; };
  for (const group of same) {
    const ids = group.map((p) => p.join(' '));
    for (const id of ids) if (!parent.has(id)) parent.set(id, id);
    for (const id of ids.slice(1)) parent.set(find(id), find(ids[0]));
  }
  const phrases = new Map();
  for (const id of parent.keys()) phrases.set(id, '=' + find(id));
  for (const group of related) for (const p of group) {
    const id = p.join(' ');
    if (!phrases.has(id)) phrases.set(id, p.length > 1 ? '=' + id : id);
  }
  const near = new Map();
  for (const group of related) {
    const keys = group.map((p) => phrases.get(p.join(' ')));
    for (const a of keys) for (const b of keys) if (a !== b) {
      if (!near.has(a)) near.set(a, new Set());
      near.get(a).add(b);
    }
  }
  let longest = 1;
  for (const id of phrases.keys()) longest = Math.max(longest, id.split(' ').length);
  return { phrases, near, longest, problems };
}

/**
 * Returns [{ key, text, base, slip }]. `text` is the wording from the question, for showing to people.
 * `correct` may map a stem to a known one, for spelling slips.
 */
export function tokenize(text, synonyms, correct = null) {
  const raw = words(text);
  const slips = new Set();
  const stems = raw.map((w, i) => {
    const s = stem(w);
    const better = correct && !STOP.has(w) ? correct(s) : s;
    if (better !== s) slips.add(i);
    return better;
  });
  const slipped = (i, n) => { for (let k = i; k < i + n; k++) if (slips.has(k)) return true; return false; };
  const out = new Map();
  for (let i = 0; i < raw.length;) {
    let taken = 0;
    for (let n = Math.min(synonyms.longest, raw.length - i); n > 0; n--) {
      const key = synonyms.phrases.get(stems.slice(i, i + n).join(' '));
      // A one-word synonym that is also a filler word is ignored, or "it" would match "information technology".
      if (key && !(n === 1 && STOP.has(raw[i]))) {
        if (!out.has(key)) out.set(key, { key, text: raw.slice(i, i + n).join(' '), base: n === 1 && WEAK.has(stems[i]) ? 0.35 : 1, slip: slipped(i, n) });
        taken = n;
        break;
      }
    }
    if (!taken) {
      const w = raw[i];
      const key = stems[i];
      if (!STOP.has(w) && (w.length > 1 || /\d/.test(w)) && !out.has(key)) {
        out.set(key, { key, text: w, base: WEAK.has(key) ? 0.35 : 1, slip: slips.has(i) });
      }
      taken = 1;
    }
    i += taken;
  }
  return [...out.values()];
}
