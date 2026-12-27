// The answer library: one table of every answer worth keeping, which can be opened again as a past file.
import { clean } from './text.js';

export const LIBRARY_HEADER = ['Question', 'Answer', 'Comment', 'Date', 'Source'];

/**
 * entries: the past answers in use. questions and decisions: the new questionnaire and what was accepted.
 * Rules:
 *  - an answer accepted today replaces past answers to the same question wording, and gets today's date
 *  - the same question with the same answer in several files is kept once, with its newest date
 *  - past answers that disagree with each other are all kept, because nobody has chosen between them
 */
export function buildLibrary(entries, questions, decisions, { today, fileName }) {
  const fresh = new Map();
  for (const q of questions) {
    const d = decisions.get(q.id);
    if (d?.state === 'accepted') fresh.set(clean(q.question), { question: q.question, answer: d.answer, comment: d.comment || '', date: today, source: `${fileName}, ${q.sheetName}, row ${q.row + 1}` });
  }
  const kept = new Map(); let replaced = 0; let merged = 0;
  for (const e of entries) {
    const question = clean(e.question);
    if (fresh.has(question)) { replaced++; continue; }
    const key = `${question}|${clean(e.answer)}|${clean(e.comment || '')}`;
    const row = { question: e.question, answer: e.answer, comment: e.comment || '', date: e.date || '', source: `${e.source.file}, ${e.source.sheet}, row ${e.source.row}` };
    const before = kept.get(key);
    if (before) { merged++; if (row.date > before.date) kept.set(key, row); } else kept.set(key, row);
  }
  const all = [...kept.values(), ...fresh.values()];
  return { rows: [LIBRARY_HEADER, ...all.map((r) => [r.question, r.answer, r.comment, r.date, r.source])], added: fresh.size, replaced, merged, total: all.length };
}
