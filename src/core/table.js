// Opens a file as sheets of rows and works out which columns hold what.
import { decodeText, parseCsv, unguard } from './csv.js';
import { readDocx } from './docx.js';
import { readXlsx, FileProblem, columnName } from './xlsx.js';
import { parseDate } from './dates.js';

export const ROLES = ['question', 'answer', 'comment', 'date'];

export function openFile(name, bytes) {
  if (/\.(csv|tsv|txt)$/i.test(name)) {
    const { rows: raw, delimiter, unclosedQuote } = parseCsv(decodeText(bytes));
    const rows = raw.map((r) => r.map(unguard));
    if (!rows.some((r) => r.some((c) => c.trim()))) throw new FileProblem('This file is empty.');
    return { name, type: 'csv', bytes, delimiter, warning: unclosedQuote ? 'A quotation mark in this file is never closed, so some rows may be joined together.' : '', sheets: [{ name: name.replace(/\.\w+$/, ''), hidden: false, rows }] };
  }
  if (/\.xlsx$/i.test(name)) return { name, type: 'xlsx', bytes, warning: '', sheets: readXlsx(bytes).sheets };
  if (/\.docx$/i.test(name)) return { name, type: 'docx', bytes, delimiter: ',', warning: '', sheets: readDocx(bytes) };
  throw new FileProblem('Only .xlsx, .docx, .csv and .tsv files can be opened. Save the file in one of those formats first.');
}

const HEADERS = {
  question: [/^(?:security |control |the )?questions?(?: text| description)?$/, /\bquestions?\b|\brequirements?\b/, /\bcontrol (?:description|statement)\b|\bquery\b|\bask\b/],
  answer: [/^(?:your |vendor |supplier |our )?(?:answer|response|reply)s?$/, /\banswers?\b|\bresponses?\b|\brepl(?:y|ies)\b/, /\byes ?\/ ?no\b|\bcompliant\b/],
  comment: [/^comments?$|^notes?$|^remarks?$/, /\bcomments?\b|\bremarks?\b|\bnotes?\b|\bexplanations?\b/, /\bdetails?\b|\bevidence\b|\bjustification\b/],
  date: [/^(?:answer(?:ed)? |last )?(?:date|updated|reviewed)$/, /\bdate\b|\banswered on\b|\blast (?:updated|reviewed)\b|\bas of\b/],
};
const NOT_THESE = {
  question: /\b(?:id|no|num|number|ref|type|category|#)\b|#/,
  answer: /\b(?:id|type|options?|date|format|guidance|by|allowed|expected)\b/,
  comment: /\b(?:date|by|reviewer|customer)\b/,
  date: /\bdue\b/,
};

function headerScore(role, text) {
  const s = String(text).toLowerCase().replace(/[_*:]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s || s.length > 60 || NOT_THESE[role].test(s)) return 0;
  const i = HEADERS[role].findIndex((re) => re.test(s));
  return i < 0 ? 0 : 3 - i;
}

/** Returns { headerRow, question, answer, comment, date }. Columns are -1 when not found. */
export function guessColumns(rows, { needAnswer = true } = {}) {
  let best = { headerRow: -1, total: 0 };
  for (let r = 0; r < Math.min(rows.length, 30); r++) {
    const pick = {}; let total = 0; const used = new Set();
    for (const role of ROLES) {
      let top = 0; let col = -1;
      rows[r].forEach((cell, c) => { const s = headerScore(role, cell); if (s > top && !used.has(c)) { top = s; col = c; } });
      pick[role] = col; if (col >= 0) { used.add(col); total += top; }
    }
    if (pick.question >= 0 && Object.values(pick).filter((c) => c >= 0).length >= (needAnswer ? 2 : 1) && total > best.total) best = { headerRow: r, ...pick, total };
  }
  if (best.headerRow >= 0) { const { total, ...rest } = best; return rest; }

  // No header we recognise: the question column is the one with the most question-like text.
  const width = Math.max(0, ...rows.slice(0, 200).map((r) => r.length));
  let question = -1; let top = 0;
  for (let c = 0; c < width; c++) {
    let s = 0;
    for (const r of rows.slice(0, 200)) { const v = r[c] || ''; if (/\?\s*$/.test(v)) s += 3; else if (v.split(' ').length > 4) s += 1; }
    if (s > top) { top = s; question = c; }
  }
  return { headerRow: -1, question, answer: question >= 0 && question + 1 < width ? question + 1 : -1, comment: -1, date: -1 };
}

const ASKS = /^(?:do|does|did|is|are|was|were|has|have|had|can|could|will|would|should|how|what|when|where|which|who|why|describe|explain|provide|list|state|confirm|detail|give|name|attach|please|outline|specify|indicate|if)\b/i;
export function looksLikeHeading(row, questionColumn) {
  const text = row[questionColumn].trim();
  return !text.includes('?') && text.split(/\s+/).length <= 6 && !ASKS.test(text)
    && row.every((v, c) => c === questionColumn || !v.trim() || v.trim() === text || /^[\d.]+$/.test(v.trim()));
}

function listAt(sheet, r, c) {
  if (c < 0) return null;
  const list = (sheet.lists || []).find((l) => l.ranges.some(({ a, b }) => r >= a.r && r <= b.r && c >= a.c && c <= b.c));
  return list || null;
}
/** The choices of a drop-down list in this cell, or null. */
export const optionsAt = (sheet, r, c) => listAt(sheet, r, c)?.values ?? null;

const at = (row, c) => (c >= 0 ? (row[c] ?? '').trim() : '');

/** Past answers from one sheet. `fallbackDate` is used for rows without a date of their own. */
export function readAnswers(file, sheet, map, fallbackDate = '') {
  const entries = []; let blank = 0;
  sheet.rows.forEach((row, r) => {
    if (r <= map.headerRow || !at(row, map.question)) return;
    let answer = at(row, map.answer); let comment = at(row, map.comment);
    if (!answer && comment) { answer = comment; comment = ''; }
    if (!answer) { blank++; return; }
    const own = parseDate(at(row, map.date));
    const d = own.date ? own : parseDate(fallbackDate);
    entries.push({ question: at(row, map.question), answer, comment, date: d.date, unclearDate: d.unclear, source: { file: file.name, sheet: sheet.name, row: r + 1 } });
  });
  return { entries, blank };
}

export function readQuestions(sheet, sheetIndex, map, { includeHeadings = false } = {}) {
  const questions = []; const headings = [];
  sheet.rows.forEach((row, r) => {
    const text = at(row, map.question);
    if (r <= map.headerRow || !text) return;
    const item = { id: `${sheetIndex}:${r}`, sheet: sheetIndex, sheetName: sheet.name, row: r, question: text, existing: at(row, map.answer), options: optionsAt(sheet, r, map.answer), listOnly: !!listAt(sheet, r, map.answer)?.only, hasComment: map.comment >= 0 };
    if (!includeHeadings && looksLikeHeading(row, map.question)) headings.push(item); else questions.push(item);
  });
  return { questions, headings };
}

export function columnLabel(sheet, map, c) {
  const head = map.headerRow >= 0 ? (sheet.rows[map.headerRow]?.[c] || '').trim() : '';
  return `${columnName(c)}${head ? `: ${head.slice(0, 40)}` : ''}`;
}
