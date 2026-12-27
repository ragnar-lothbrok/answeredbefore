// Fits a past answer to a cell that only allows a few choices, and joins answers for two-part questions.
import { polarity } from './match.js';

const MEANS = {
  yes: /^(?:yes|y|true|compliant|in place|implemented)$/i,
  no: /^(?:no|n|false|non[- ]compliant|not in place|not implemented)$/i,
  'not applicable': /^(?:n\/?a|not applicable)$/i,
  'partly or planned': /^(?:partial|partially|partly|planned|in progress)$/i,
};
const capital = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/**
 * Returns { answer, comment, onList, fitted }.
 * "Yes, AES-256." with the choices Yes / No becomes answer "Yes" and comment "AES-256.".
 * When no choice clearly fits, the answer is left alone and onList is false.
 */
export function fitToOptions(answer, comment, options) {
  const a = answer.trim();
  const lower = a.toLowerCase();
  const same = options.find((o) => o.trim().toLowerCase() === lower);
  if (same) return { answer: same, comment, onList: true, fitted: false };
  let rest;
  // The longest choice the answer starts with, as a whole word.
  let pick = [...options].sort((x, y) => y.length - x.length).find((o) => {
    const t = o.trim().toLowerCase();
    return t && lower.startsWith(t) && !/[\p{L}\p{N}]/u.test(lower[t.length] || '');
  });
  if (pick) rest = a.slice(pick.trim().length).replace(/^[\s,.;:–—-]+/, '');
  else {
    const kind = polarity({ answer: a, comment: '' });
    const fits = kind ? options.filter((o) => MEANS[kind].test(o.trim())) : [];
    if (fits.length !== 1) return { answer, comment, onList: false, fitted: false };
    pick = fits[0];
    rest = MEANS[kind].test(a) ? '' : a;
  }
  return { answer: pick, comment: [capital(rest), comment].filter(Boolean).join('\n'), onList: true, fitted: true };
}

/**
 * Builds one draft from the parts of a two-part question.
 * With a drop-down list and a comment column, and when every part fits the same choice, that choice
 * is the answer and the details go to the comment. Otherwise each part gets its own line in the answer.
 */
export function joinParts(parts, options = null, hasComment = false) {
  const label = (p) => capital(p.term);
  const dates = parts.map((p) => p.entry.date).filter(Boolean).sort();
  const basis = {
    question: parts.map((p) => p.entry.question).join(' | '),
    source: parts.map((p) => `${p.entry.source.file}, ${p.entry.source.sheet}, row ${p.entry.source.row}`).join('; '),
    date: dates.length === parts.length ? dates[0] : '',
    score: Math.min(...parts.map((p) => Math.round(p.score * 100))),
    matched: parts.map((p) => `${p.term}: ${p.matched.map((m) => m.text).join(', ')}`).join(' | '),
    warnings: [`Put together from ${parts.length} past answers, one for each part of the question`, ...parts.flatMap((p) => p.notes.map((n) => `${label(p)}: ${n.why}`))].join('. '),
  };
  if (options && hasComment) {
    const fitted = parts.map((p) => fitToOptions(p.entry.answer, p.entry.comment || '', options));
    if (fitted.every((f) => f.onList && f.answer === fitted[0].answer)) {
      return { answer: fitted[0].answer, comment: parts.map((p, i) => `${label(p)}: ${fitted[i].comment.replace(/\n/g, ' ') || fitted[i].answer}`).join('\n'), basis };
    }
  }
  return { answer: parts.map((p) => `${label(p)}: ${p.entry.answer}${p.entry.comment ? ` ${p.entry.comment}` : ''}`).join('\n'), comment: '', basis };
}
