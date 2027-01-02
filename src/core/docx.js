// Reads the tables of a Word (.docx) file as sheets of rows, and writes answers back into the table cells.
// Only the cells that get an answer are changed. Everything else in the document is copied as it was.
import { zipSync, strToU8 } from 'fflate';
import { tags, attr, unescapeXml, escapeXml, legal, asUtf8, unzip, FileProblem } from './xlsx.js';
import { decodeText } from './csv.js';

const PART = 'word/document.xml';
const MARK_START = new Set(['bookmarkStart', 'commentRangeStart', 'permStart']);
const MARK_END = new Set(['bookmarkEnd', 'commentRangeEnd', 'permEnd']);
const TRACKED = new Set(['ins', 'del', 'moveFrom', 'moveTo', 'rPrChange', 'pPrChange', 'tcPrChange', 'cellIns', 'cellDel']);
const PICTURES = new Set(['drawing', 'pict', 'object']);
const OLD_FIELDS = new Set(['fldChar', 'fldSimple']);
const PLAIN_FIELDS = new Set(['rich', 'text', 'comboBox', 'dropDownList']);

/** Walks the document once. Returns the tables that are not inside another table, with the position of every cell. */
function scan(xml) {
  const tables = []; const open = []; // open tables, innermost last
  const fields = []; // open content controls, innermost last
  const path = []; // open element names
  let skip = 0; let textFrom = -1; let props = null;
  const table = () => open[open.length - 1];
  const cell = () => table()?.cell;
  const add = (text) => { const c = cell(); if (c && !fields.some((f) => f.placeholder && f.inside)) c.text += text; };
  const flag = (name) => { for (const t of open) if (t.cell) t.cell[name] = true; };
  for (const t of tags(xml)) {
    // Newer drawings carry a copy of themselves for old programs. Reading both would repeat the text.
    if (t.name === 'Fallback') { if (!t.self) skip += t.close ? -1 : 1; continue; }
    if (skip) continue;
    const field = fields[fields.length - 1];
    if (t.name === 'checkbox' && field && !t.close) field.kind = 'checkbox';
    if (t.prefix !== 'w:') continue;
    const parent = path[path.length - 1];
    if (t.close) path.pop(); else if (!t.self) path.push(t.name);

    if (t.name === 'tbl') {
      if (!t.close) { if (!t.self) { if (cell()) cell().nested = true; open.push({ rows: [], row: null, cell: null, grid: null, widths: [] }); } continue; }
      const done = open.pop(); if (!done) continue;
      // A table inside a cell becomes text in that cell.
      if (open.length) add(`${grid(done).map((r) => r.filter(Boolean).join(' | ')).filter(Boolean).join('\n')}\n`);
      else tables.push(done);
      continue;
    }
    if (t.name === 'sdt') {
      if (!t.close) {
        const f = { kind: 'rich', options: [], placeholder: false, inside: false, inline: path.lastIndexOf('p') > path.lastIndexOf('tc'), start: -1, end: -1 };
        fields.push(f);
        if (cell()) cell().fields.push(f); else if (table()?.row) table().around = f;
      } else { const f = fields.pop(); if (table()?.around === f) table().around = null; }
      continue;
    }
    if (field && t.name === 'sdtContent') { if (t.close) { field.end = t.start; field.inside = false; } else { field.start = t.end; field.end = t.end; field.inside = !t.self; if (t.self) field.kind = 'empty'; } continue; }
    if (field && !field.inside) {
      if (t.close) { if (t.name === 'rPr' && field.rPrFrom !== undefined) field.rPr = xml.slice(field.rPrFrom, t.end); continue; }
      if (['text', 'comboBox', 'dropDownList', 'date', 'picture', 'docPartObj', 'docPartList', 'equation', 'citation', 'bibliography', 'group'].includes(t.name)) { field.kind = t.name; if (t.name === 'text') field.lines = /^(1|true|on)$/.test(attr(t.attrs, 'w:multiLine') || ''); }
      else if (t.name === 'listItem') { const v = attr(t.attrs, 'w:displayText') ?? attr(t.attrs, 'w:value') ?? ''; if (v.trim() && !/^choose an item\.?$/i.test(v.trim()) && attr(t.attrs, 'w:value') !== '') field.options.push(v.trim()); }
      else if (t.name === 'showingPlcHdr') { if (!/^(0|false|off)$/.test(attr(t.attrs, 'w:val') || '')) { field.placeholder = true; field.flag = { start: t.start, end: t.self ? t.end : t.end + '</w:showingPlcHdr>'.length }; } }
      else if (t.name === 'dataBinding') field.bound = true;
      else if (t.name === 'lock') field.locked = /content/i.test(attr(t.attrs, 'w:val') || '');
      else if (t.name === 'rPr') { if (!t.self) field.rPrFrom = t.start; }
      continue;
    }
    if (!open.length) continue;
    const here = table();
    if (t.name === 'tblGrid') { if (t.close) here.grid = t.start; continue; }
    if (t.name === 'gridCol' && !t.close) { here.widths.push(t); continue; }
    if (t.name === 'tr') {
      if (t.close) { if (here.row) here.row.end = t.start; here.row = null; } else if (!t.self) { here.row = { cells: [], before: 0, end: -1 }; here.rows.push(here.row); }
    } else if (t.name === 'gridBefore' && here.row && !t.close) here.row.before = span(t);
    else if (t.name === 'tc') {
      if (t.close) { if (here.cell) here.cell.end = t.start; here.cell = null; }
      else if (here.row && !t.self) { here.cell = { text: '', span: 1, body: t.end, end: -1, fields: [], around: here.around || null, starts: '', ends: '' }; here.row.cells.push(here.cell); }
    } else if (here.cell) {
      const c = here.cell;
      if (t.name === 'tcPr') { if (t.close || t.self) { c.body = t.end; if (!t.self) c.props = xml.slice(props, t.end); } else props = t.start; }
      else if (t.name === 'gridSpan' && !t.close) c.span = Math.max(1, span(t));
      else if (t.name === 'tcW' && !t.close) here.widths.push(t);
      else if (t.name === 'vMerge' && !t.close) c.below = (attr(t.attrs, 'w:val') || 'continue') !== 'restart';
      else if (t.name === 'pPr' && parent !== 'pPrChange') { if (t.close) { if (c.pPr === undefined && c.pPrFrom !== undefined) c.pPr = xml.slice(c.pPrFrom, t.end); } else if (!t.self && c.pPrFrom === undefined) c.pPrFrom = t.start; }
      else if (t.name === 'rPr') {
        if (t.close) { if (c.rPrFrom >= 0) { const key = c.rPrOf; c[key] ??= xml.slice(c.rPrFrom, t.end); } c.rPrFrom = -1; }
        else if (!t.self && (parent === 'r' || parent === 'pPr') && !fields.some((f) => f.placeholder)) { c.rPrFrom = t.start; c.rPrOf = parent === 'r' ? 'rPr' : 'markRPr'; }
      } else if (t.name === 'p' && t.close) add('\n');
      else if ((t.name === 'br' || t.name === 'cr') && !t.close) add('\n');
      else if (t.name === 'tab' && !t.close && parent === 'r') add(' ');
      else if (t.name === 'noBreakHyphen' && !t.close) add('-');
      else if (t.name === 't' && !t.self) { if (t.close) { if (textFrom >= 0) add(unescapeXml(xml.slice(textFrom, t.start))); textFrom = -1; } else textFrom = t.end; }
      else if (MARK_START.has(t.name) && !t.close) c.starts += xml.slice(t.start, t.end);
      else if (MARK_END.has(t.name) && !t.close) c.ends += xml.slice(t.start, t.end);
      else if (t.name === 'commentReference' && !t.close) c.ends += `<w:r>${xml.slice(t.start, t.end)}</w:r>`;
      if (TRACKED.has(t.name)) flag('tracked');
      else if (PICTURES.has(t.name)) flag('picture');
      else if (OLD_FIELDS.has(t.name)) flag('oldField');
    }
  }
  return tables.filter((t) => { const rows = grid(t); return rows.length > 1 && rows.some((r) => r.length > 1); });
}
const span = (t) => Math.max(0, Math.min(60, Number(attr(t.attrs, 'w:val')) || 0));

/** Cells that cover several columns are followed by empty ones, so that columns line up. */
const grid = (table) => table.rows.map((r) => [...Array(r.before).fill(''), ...r.cells.flatMap((c) => [c.text.replace(/[ \t]+\n/g, '\n').trim(), ...Array(c.span - 1).fill('')])]);

function cellAt(row, column) {
  let at = row.before;
  for (const cell of row.cells) { if (column >= at && column < at + cell.span) return { cell, first: at }; at += cell.span; }
  return null;
}
const choices = (cell) => [cell.around, ...cell.fields].find((f) => f && f.options.length && (f.kind === 'dropDownList' || f.kind === 'comboBox'));

function openDocument(bytes) {
  const files = unzip(bytes, '.docx');
  if (!files[PART]) throw new FileProblem('No document was found inside this file.');
  return { files, xml: decodeText(files[PART]) };
}

/** Returns [{ name, hidden, rows, lists }], one per table that is not inside another table. */
export function readDocx(bytes) {
  const sheets = scan(openDocument(bytes).xml).map((table, i) => {
    const lists = [];
    table.rows.forEach((row, r) => {
      let c = row.before;
      for (const cell of row.cells) { const f = choices(cell); if (f) lists.push({ ranges: [{ a: { r, c }, b: { r, c } }], values: f.options, only: f.kind === 'dropDownList' }); c += cell.span; }
    });
    return { name: `Table ${i + 1}`, hidden: false, rows: grid(table), lists };
  });
  if (!sheets.length) throw new FileProblem('No tables were found in this Word file. Only questionnaires laid out as a table can be read.');
  return sheets;
}

/** Why an answer cannot go into this cell, or an empty string. */
function refusal(cell, text) {
  const fields = [cell.around, ...cell.fields].filter(Boolean);
  if (cell.below) return 'The answer cell is merged with a row above it';
  if (cell.nested) return 'The answer cell holds another table';
  if (cell.picture) return 'The answer cell holds a picture or a drawing';
  if (cell.tracked) return 'The answer cell has tracked changes. Accept or reject them in Word first';
  if (cell.oldField) return 'The answer cell holds an old-style form field';
  if (fields.length > 1) return 'The answer cell holds more than one form field';
  const [f] = fields;
  if (!f) return '';
  if (!PLAIN_FIELDS.has(f.kind)) return 'The answer cell holds a form field that is not for text, such as a tick box or a date';
  if (f.locked) return 'The form field in the answer cell is locked';
  if (f.bound) return 'The form field in the answer cell is linked to other data in the document';
  if (f.kind === 'dropDownList' && !pick(f, text)) return 'The answer is not one of the choices in this drop-down list';
  return '';
}
const pick = (f, text) => f.options.find((o) => o.toLowerCase() === text.trim().toLowerCase());

const run = (rPr, text) => `<w:r>${rPr || ''}${String(text).replace(/\r\n?/g, '\n').split('\n').map((line) => line.split('\t').map((s) => (s ? `<w:t xml:space="preserve">${escapeXml(legal(s))}</w:t>` : '')).join('<w:tab/>')).join('<w:br/>')}</w:r>`;

/**
 * edits: [{ sheet, row, column, text, avoid }], all indexes from 0. A column after the last one is added to the table.
 * Returns { bytes, skipped: [{ ...edit, why }] }.
 */
export function patchDocx(bytes, edits) {
  const { files, xml } = openDocument(bytes);
  const tables = scan(xml); const skipped = []; const changes = [];
  const replace = (start, end, text) => changes.push({ start, end, text });
  for (const index of new Set(edits.map((e) => e.sheet))) {
    const table = tables[index]; const width = Math.max(...grid(table).map((r) => r.length));
    const taken = new Set(); const added = new Map();
    for (const e of edits) {
      if (e.sheet !== index) continue;
      const row = table.rows[e.row];
      const fail = (why) => skipped.push({ ...e, why });
      if (!row) { fail('The row was not found in the table'); continue; }
      if (e.column >= width) { added.set(row, e.text); continue; }
      const found = cellAt(row, e.column);
      if (!found) { fail('This row has no answer cell'); continue; }
      const { cell, first } = found;
      if (e.avoid?.some((c) => c >= first && c < first + cell.span)) { fail('The answer cell is merged with the question'); continue; }
      if (taken.has(cell)) { fail('Another answer already uses this merged cell'); continue; }
      const why = refusal(cell, e.text);
      if (why) { fail(why); continue; }
      taken.add(cell);
      const f = cell.fields[0] || cell.around;
      let { text } = e;
      if (f?.kind === 'dropDownList') text = pick(f, text);
      else if (f?.kind === 'text' && !f.lines) text = text.replace(/\s*\n\s*/g, ' ');
      const rPr = cell.rPr || f?.rPr || cell.markRPr;
      if (f?.flag) replace(f.flag.start, f.flag.end, '');
      if (cell.fields.length) replace(f.start, f.end, f.inline ? run(rPr, text) : `<w:p>${cell.pPr || ''}${run(rPr, text)}</w:p>`);
      else replace(cell.body, cell.end, `<w:p>${cell.pPr || ''}${cell.starts}${run(rPr, text)}${cell.ends}</w:p>`);
    }
    if (added.size) addColumn(table, added, replace);
  }
  changes.sort((a, b) => a.start - b.start || a.end - b.end);
  let out = ''; let at = 0;
  for (const c of changes) { out += xml.slice(at, c.start) + c.text; at = c.end; }
  files[PART] = strToU8(asUtf8(out + xml.slice(at)));
  return { bytes: zipSync(files, { level: 6 }), skipped };
}

/** Adds one column at the right. The others get a quarter narrower, so the table stays as wide as it was. */
function addColumn(table, texts, replace) {
  const size = (t) => Number(attr(t.attrs, 'w:w'));
  const columns = table.widths.filter((t) => t.name === 'gridCol');
  const total = columns.reduce((n, t) => n + (size(t) || 0), 0);
  for (const t of table.widths) {
    if (!size(t) || /^(auto|nil)$/.test(attr(t.attrs, 'w:type') || '')) continue;
    // A percentage may be written with a percent sign, which Number() does not read, so those are left alone.
    replace(t.start, t.end, `<w:${t.name}${t.attrs.replace(/(\sw:w\s*=\s*)("[^"]*"|'[^']*')/, (m, name) => `${name}"${Math.round(size(t) * 0.75)}"`)}${t.self ? '/>' : '>'}`);
  }
  const wide = Math.round(total / 4);
  if (table.grid !== null) replace(table.grid, table.grid, `<w:gridCol w:w="${wide}"/>`);
  for (const row of table.rows) {
    const last = row.cells[row.cells.length - 1]; const text = texts.get(row);
    const look = (last?.tracked ? '' : last?.props || '').replace(/^<w:tcPr[^>]*>|<\/w:tcPr>$/g, '').replace(/<w:(?:tcW|gridSpan|vMerge|hMerge)\b[^>]*?\/>/g, '');
    const pPr = last?.tracked ? '' : last?.pPr || '';
    replace(row.end, row.end, `<w:tc><w:tcPr>${total ? `<w:tcW w:w="${wide}" w:type="dxa"/>` : ''}${look}</w:tcPr><w:p>${pPr}${text === undefined ? '' : run(last?.tracked ? '' : last?.rPr, text)}</w:p></w:tc>`);
  }
}
