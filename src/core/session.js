// A session is one JSON file the user downloads and opens again. Nothing is kept in the browser.
import { FileProblem } from './xlsx.js';

const FORMAT = 'answeredbefore-session';

const toBase64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** state: { past: [{file, sheets}], fresh: {file, sheets} | null, decisions: Map, settings } */
export function saveSession({ past, fresh, decisions, settings }) {
  const pack = (x) => ({ name: x.file.name, data: toBase64(x.file.bytes), sheets: x.sheets });
  return JSON.stringify({ format: FORMAT, version: 1, settings, past: past.map(pack), fresh: fresh && pack(fresh), decisions: [...decisions] });
}

const isObject = (x) => x && typeof x === 'object' && !Array.isArray(x);
const text = (x) => (typeof x === 'string' ? x : '');
const column = (x) => (Number.isInteger(x) && x >= -1 && x < 20000 ? x : -1);

function readSheets(list) {
  if (!Array.isArray(list)) throw 0;
  return list.map((s) => ({
    use: s.use === true, date: text(s.date), includeHeadings: s.includeHeadings === true,
    map: { headerRow: column(s.map.headerRow), question: column(s.map.question), answer: column(s.map.answer), comment: column(s.map.comment), date: column(s.map.date) },
  }));
}

/** Checks every field, because a session file can be edited or damaged. `open` turns a name and bytes into a file. */
export function loadSession(json, open) {
  let raw;
  try { raw = JSON.parse(json); } catch { throw new FileProblem('This is not a saved session file.'); }
  if (!isObject(raw) || raw.format !== FORMAT) throw new FileProblem('This is not a saved session file.');
  if (raw.version !== 1) throw new FileProblem('This session was saved by a different version of this page.');
  try {
    const unpack = (x) => {
      const file = open(text(x.name), fromBase64(x.data)); const sheets = readSheets(x.sheets);
      if (sheets.length !== file.sheets.length) throw 0;
      return { file, sheets };
    };
    const decisions = new Map();
    for (const [id, d] of raw.decisions) {
      if (typeof id !== 'string' || !isObject(d) || d.state !== 'accepted' || typeof d.answer !== 'string' || !d.answer.trim()) continue;
      const b = isObject(d.basis) ? d.basis : null;
      decisions.set(id, {
        state: 'accepted', answer: d.answer, comment: text(d.comment), edited: d.edited === true, question: text(d.question),
        basis: b && { question: text(b.question), source: text(b.source), date: text(b.date), score: Number(b.score) || 0, matched: text(b.matched), warnings: text(b.warnings) },
      });
    }
    const s = isObject(raw.settings) ? raw.settings : {};
    return {
      past: raw.past.map(unpack), fresh: raw.fresh ? unpack(raw.fresh) : null, decisions,
      settings: { maxMonths: Number.isInteger(s.maxMonths) && s.maxMonths >= 0 && s.maxMonths <= 600 ? s.maxMonths : 12, synonyms: typeof s.synonyms === 'string' ? s.synonyms : null, watch: text(s.watch) },
    };
  } catch (e) {
    if (e instanceof FileProblem) throw e;
    throw new FileProblem('This session file is damaged or incomplete.');
  }
}
