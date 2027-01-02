import { writeCsv } from './csv.js';
import { patchXlsx } from './xlsx.js';
import { patchDocx } from './docx.js';
import { strToU8 } from 'fflate';

export const REVIEW_HEADER = ['Sheet', 'Row', 'Question', 'Your answer', 'Your comment', 'State', 'Past question used', 'Source file', 'Answer date', 'Score', 'Matched words', 'Things to check'];

/** decisions: Map id -> { state, answer, comment, basis } where basis describes the past answer that was used. */
export function reviewRows(questions, decisions, suggestions) {
  return [REVIEW_HEADER, ...questions.map((q) => {
    const d = decisions.get(q.id); const accepted = d?.state === 'accepted';
    const top = suggestions.get(q.id)?.suggestions[0];
    const b = accepted ? d.basis : top && describe(top);
    const state = accepted ? (d.basis ? (d.edited ? 'Accepted, edited' : 'Accepted') : 'Accepted, written by hand') : 'Not answered';
    return [q.sheetName, q.row + 1, q.question, accepted ? d.answer : '', accepted ? d.comment || '' : '', state,
      b?.question || '', b?.source || '', b?.date || '', b ? String(b.score) : '', b?.matched || '', b?.warnings || ''];
  })];
}

/** A flat, storable summary of one suggestion. */
export function describe(s) {
  return {
    question: s.entry.question,
    source: `${s.entry.source.file}, ${s.entry.source.sheet}, row ${s.entry.source.row}`,
    date: s.entry.date || '',
    score: Math.round(s.score * 100),
    matched: s.matched.map((m) => (m.how === 'same' && m.text === m.with ? m.text : `${m.text} / ${m.with}${m.how === 'same' ? '' : ` (${m.how})`}`)).join(', '),
    warnings: [...s.traps.map((t) => t.why), ...s.notes.map((n) => n.why)].join('. '),
  };
}

/** Column to write answers to. A sheet without an answer column gets a new one after the last used column. */
export function answerColumns(sheet, map) {
  const width = Math.max(0, ...sheet.rows.map((r) => r.length));
  return { answer: map.answer >= 0 ? map.answer : width, comment: map.comment, isNew: map.answer < 0 };
}

/**
 * file: the opened new questionnaire. maps: column choice per sheet index.
 * internal: also include the review sheet. Never send that copy to a customer, it names your sources.
 */
export function exportQuestionnaire(file, maps, questions, decisions, suggestions, { internal = false } = {}) {
  const edits = [];
  const headed = new Set();
  for (const q of questions) {
    const d = decisions.get(q.id);
    if (d?.state !== 'accepted') continue;
    const map = maps[q.sheet]; const cols = answerColumns(file.sheets[q.sheet], map);
    if (cols.isNew && map.headerRow >= 0 && !headed.has(q.sheet)) { headed.add(q.sheet); edits.push({ sheet: q.sheet, row: map.headerRow, column: cols.answer, text: 'Answer' }); }
    const avoid = [map.question];
    edits.push({ id: q.id, sheet: q.sheet, row: q.row, column: cols.answer, text: d.answer, avoid });
    if (d.comment) {
      if (cols.comment >= 0) edits.push({ id: q.id, sheet: q.sheet, row: q.row, column: cols.comment, text: d.comment, avoid });
      else edits[edits.length - 1].text = `${d.answer}\n${d.comment}`;
    }
  }
  const stem = file.name.replace(/\.\w+$/, '');
  const suffix = internal ? 'internal review' : 'answered';
  if (file.type === 'xlsx') {
    const { bytes, skipped } = patchXlsx(file.bytes, edits, { review: internal ? reviewRows(questions, decisions, suggestions) : null });
    return { name: `${stem} - ${suffix}.xlsx`, bytes, skipped, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  }
  if (file.type === 'docx' && !internal) {
    const { bytes, skipped } = patchDocx(file.bytes, edits);
    return { name: `${stem} - ${suffix}.docx`, bytes, skipped, type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
  }
  let rows;
  if (internal) rows = reviewRows(questions, decisions, suggestions);
  else {
    rows = file.sheets[0].rows.map((r) => [...r]);
    for (const e of edits) { while (rows[e.row].length <= e.column) rows[e.row].push(''); rows[e.row][e.column] = e.text; }
  }
  const ext = file.delimiter === '\t' ? 'tsv' : 'csv';
  return { name: `${stem} - ${suffix}.${ext}`, bytes: strToU8(writeCsv(rows, file.delimiter)), skipped: [], type: 'text/csv;charset=utf-8' };
}
