// Reads XLSX files and writes answers back by changing only the cells that need it.
// Everything else in the file (styles, widths, merged cells, drop-downs, other sheets) is copied as it was.
import { unzipSync, zipSync, strToU8 } from 'fflate';
import { serialToIso } from './dates.js';
import { looksLikeFormula, decodeText } from './csv.js';

const MAX_UNZIPPED = 300 * 1024 * 1024;
export const MAX_CELL = 32767;

export class FileProblem extends Error {}

const TAG = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([A-Za-z_][\w.\-]*:)?([A-Za-z_][\w.\-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;

export function* tags(xml, from = 0) {
  const re = new RegExp(TAG.source, 'g'); re.lastIndex = from;
  let m;
  while ((m = re.exec(xml))) {
    if (!m[3]) continue;
    const self = m[4].endsWith('/');
    yield { close: m[1] === '/', prefix: m[2] || '', name: m[3], attrs: self ? m[4].slice(0, -1) : m[4], self, start: m.index, end: re.lastIndex };
  }
}
export function attr(attrs, name) {
  const m = attrs.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`));
  return m ? unescapeXml(m[1] ?? m[2]) : undefined;
}
export function unescapeXml(s) {
  if (!s.includes('&')) return s;
  return s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, h, d, n) => {
    if (h || d) { const c = parseInt(h || d, h ? 16 : 10); return c <= 0x10ffff ? String.fromCodePoint(c) : ''; }
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[n] ?? m;
  });
}
export const cellText = (s) => unescapeXml(s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (m, t) => escapeXml(t)))
  .replace(/_x([0-9A-F]{4})_/gi, (m, h) => String.fromCharCode(parseInt(h, 16))).replace(/\r\n?/g, '\n');
export const legal = (s) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');
export const escapeXml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const writeText = (s) => escapeXml(legal(String(s).replace(/\r\n?/g, '\n')).replace(/_(?=x[0-9A-F]{4}_)/gi, '_x005F_'));

export function columnName(i) { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; }
export function columnIndex(name) { let n = 0; for (const c of name) n = n * 26 + c.charCodeAt(0) - 64; return n - 1; }
function parseRef(ref) { const m = /^\$?([A-Z]{1,3})\$?(\d+)$/.exec(ref || ''); return m ? { c: columnIndex(m[1]), r: Number(m[2]) - 1 } : null; }

function resolvePath(base, target) {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/').slice(0, -1);
  for (const p of target.split('/')) { if (p === '..') parts.pop(); else if (p !== '.') parts.push(p); }
  return parts.join('/');
}

export function unzip(bytes, kind = '.xlsx') {
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new FileProblem(`This file is password protected or in an old format. Open it in the program that made it and save it as a normal ${kind} file first.`);
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new FileProblem(`This does not look like an ${kind} file.`);
  let total = 0;
  try {
    return unzipSync(bytes, { filter: (f) => {
      total += f.originalSize;
      if (total > MAX_UNZIPPED) throw new FileProblem('This file unpacks to more than 300 MB, which is too large to open here.');
      return !f.name.endsWith('/');
    } });
  } catch (e) {
    if (e instanceof FileProblem) throw e;
    throw new FileProblem(`This ${kind} file is damaged and could not be opened.`);
  }
}

function relationships(files, part) {
  const i = part.lastIndexOf('/');
  const path = `${part.slice(0, i + 1)}_rels/${part.slice(i + 1)}.rels`;
  const list = [];
  if (files[path]) for (const t of tags(decodeText(files[path]))) if (!t.close && t.name === 'Relationship') {
    list.push({ id: attr(t.attrs, 'Id'), type: attr(t.attrs, 'Type') || '', target: resolvePath(part, attr(t.attrs, 'Target') || ''), external: attr(t.attrs, 'TargetMode') === 'External' });
  }
  return { path, list };
}

function readSharedStrings(xml) {
  const out = []; let text = null; let phonetic = 0; let open = -1;
  for (const t of tags(xml)) {
    if (t.name === 'si') { if (t.close) { out.push(text); text = null; } else { text = ''; if (t.self) out.push(''); } }
    else if (t.name === 'rPh') phonetic += t.close ? -1 : t.self ? 0 : 1;
    else if (t.name === 't' && !phonetic && text !== null) { if (t.close) { if (open >= 0) text += cellText(xml.slice(open, t.start)); open = -1; } else if (!t.self) open = t.end; }
  }
  return out;
}

const DATE_FORMATS = new Set([14, 15, 16, 17, 22, 27, 30, 36, 50, 57]);
function readDateStyles(xml) {
  const custom = new Map(); const styles = []; let inside = false;
  for (const t of tags(xml)) {
    if (t.name === 'numFmt' && !t.close) {
      const code = (attr(t.attrs, 'formatCode') || '').replace(/"[^"]*"|\\.|\[[^\]]*\]/g, '');
      custom.set(Number(attr(t.attrs, 'numFmtId')), /[yd]/i.test(code) && !/general/i.test(code));
    } else if (t.name === 'cellXfs') inside = !t.close;
    else if (t.name === 'xf' && inside && !t.close) { const id = Number(attr(t.attrs, 'numFmtId') || 0); styles.push(custom.get(id) ?? DATE_FORMATS.has(id)); }
  }
  return styles;
}

/** Walks a sheet and reports rows and cells with their positions in the XML. */
function scanSheet(xml) {
  const rows = []; const merges = []; const columnStyles = []; const lists = []; let list = null;
  let row = null; let cell = null; let r = -1; let c = -1; let inside = false; let prefix = ''; let sheetDataEnd = -1;
  for (const t of tags(xml)) {
    if (!inside) {
      if (t.name === 'worksheet' && !t.close) prefix = t.prefix;
      else if (t.name === 'sheetData' && !t.close) { inside = !t.self; if (t.self) sheetDataEnd = t.end; }
      else if (t.name === 'mergeCell' && !t.close) { const [a, b] = (attr(t.attrs, 'ref') || '').split(':').map(parseRef); if (a && b) merges.push({ a, b }); }
      else if (t.name === 'dataValidation') {
        if (t.close) { if (list?.formula && list.sqref) lists.push(list); list = null; } else list = !t.self && attr(t.attrs, 'type') === 'list' ? { sqref: attr(t.attrs, 'sqref') || '' } : null;
      } else if (list && !t.self && (t.name === 'formula1' || t.name === 'f' || t.name === 'sqref')) {
        // Newer Excel files keep some lists in an extension, with the formula and the cells in elements of their own.
        if (!t.close) list.open = t.end;
        else if (t.name === 'sqref') list.sqref = xml.slice(list.open, t.start).trim();
        else if (list.formula === undefined) list.formula = unescapeXml(xml.slice(list.open, t.start)).trim();
      }
      else if (t.name === 'col' && !t.close && attr(t.attrs, 'style')) columnStyles.push({ min: Number(attr(t.attrs, 'min')) - 1, max: Number(attr(t.attrs, 'max')) - 1, style: attr(t.attrs, 'style') });
      continue;
    }
    if (t.name === 'sheetData' && t.close) { inside = false; sheetDataEnd = t.start; }
    else if (t.name === 'row') {
      if (t.close) { if (row) { row.end = t.end; row.bodyEnd = t.start; } row = null; }
      else {
        r = Number(attr(t.attrs, 'r') || r + 2) - 1; c = -1;
        row = { r, start: t.start, openEnd: t.end, end: t.end, bodyEnd: t.end, self: t.self, attrs: t.attrs, cells: [] };
        rows.push(row); if (t.self) row = null;
      }
    } else if (t.name === 'c' && row) {
      if (t.close) { if (cell) cell.end = t.end; cell = null; }
      else {
        c = parseRef(attr(t.attrs, 'r'))?.c ?? c + 1;
        cell = { c, start: t.start, end: t.end, type: attr(t.attrs, 't') || 'n', style: attr(t.attrs, 's'), formula: false, raw: '', inline: '' };
        row.cells.push(cell); if (t.self) cell = null;
      }
    } else if (cell) {
      if (t.name === 'f') cell.formula = true;
      else if (t.name === 'v' && !t.self) { if (t.close) cell.raw = xml.slice(cell.open, t.start); else cell.open = t.end; }
      else if (t.name === 't' && !t.self) { if (t.close) cell.inline += cellText(xml.slice(cell.open, t.start)); else cell.open = t.end; }
    }
  }
  return { rows, merges, columnStyles, lists, prefix, sheetDataEnd };
}

function listValues(formula, sheet, sheets, names, depth = 0) {
  if (formula.startsWith('"')) return formula.replace(/^"|"$/g, '').replace(/""/g, '"').split(',').map((v) => v.trim()).filter(Boolean);
  const named = names.get(`${sheets.indexOf(sheet)}:${formula.replace(/^=/, '').toLowerCase()}`) ?? names.get(formula.replace(/^=/, '').toLowerCase());
  if (named !== undefined) return depth > 3 ? [] : listValues(named, sheet, sheets, names, depth + 1);
  // A whole column, such as Lists!$A:$A, is read from its first row down.
  const ref = formula.replace(/(^|!|=)\$?([A-Z]{1,3}):\$?([A-Z]{1,3})$/, (x, lead, from, to) => `${lead}${from}1:${to}1048576`);
  const m = /^=?(?:(?:'((?:[^']|'')+)'|([^'!:]+))!)?\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?$/.exec(ref);
  if (!m) return [];
  const name = m[1] ? m[1].replace(/''/g, "'") : m[2];
  const from = name ? sheets.find((s) => s.name === name) : sheet;
  if (!from) return [];
  const a = parseRef(m[3] + m[4]); const b = m[5] ? parseRef(m[5] + m[6]) : a;
  const values = [];
  for (let r = a.r; r <= Math.min(b.r, a.r + 500); r++) for (let c = a.c; c <= b.c; c++) { const v = (from.rows[r]?.[c] || '').trim(); if (v && !values.includes(v)) values.push(v); }
  return values;
}

/** Returns { name, bytes, sheets: [{ name, hidden, rows: string[][], path }] }. */
export function readXlsx(bytes) {
  const files = unzip(bytes);
  const workbookPath = relationships(files, '').list.find((x) => x.type.endsWith('/officeDocument'))?.target || 'xl/workbook.xml';
  if (!files[workbookPath]) throw new FileProblem('No workbook was found inside this file.');
  const workbookXml = decodeText(files[workbookPath]);
  const rels = relationships(files, workbookPath);
  const part = (suffix) => { const x = rels.list.find((y) => y.type.endsWith(suffix)); return x && files[x.target] ? decodeText(files[x.target]) : ''; };
  const strings = readSharedStrings(part('/sharedStrings'));
  const dateStyles = readDateStyles(part('/styles'));
  let date1904 = false; const sheets = []; const names = new Map(); let defined = null;
  for (const t of tags(workbookXml)) {
    if (t.name === 'definedName' && !t.self) {
      if (!t.close) { const local = attr(t.attrs, 'localSheetId'); defined = { key: `${local === undefined ? '' : `${local}:`}${(attr(t.attrs, 'name') || '').toLowerCase()}`, open: t.end }; }
      else if (defined) { names.set(defined.key, unescapeXml(workbookXml.slice(defined.open, t.start)).trim()); defined = null; }
    }
    if (t.close) continue;
    if (t.name === 'workbookPr') date1904 = /^(1|true)$/.test(attr(t.attrs, 'date1904') || '');
    if (t.name !== 'sheet') continue;
    const id = attr(t.attrs, '[\\w]+:id');
    const rel = rels.list.find((x) => x.id === id);
    if (!rel || !rel.type.endsWith('/worksheet') || !files[rel.target]) continue;
    sheets.push({ name: attr(t.attrs, 'name') || '', hidden: /hidden/i.test(attr(t.attrs, 'state') || ''), path: rel.target });
  }
  if (!sheets.length) throw new FileProblem('No worksheets were found inside this file.');
  for (const sheet of sheets) {
    const scan = scanSheet(decodeText(files[sheet.path]));
    sheet.rows = []; sheet.merges = scan.merges; sheet.formulas = new Set(); sheet.rawLists = scan.lists;
    for (const row of scan.rows) {
      if (row.r > 200000) break;
      const values = [];
      for (const cell of row.cells) {
        let v = '';
        if (cell.type === 's') v = strings[Number(cell.raw)] ?? '';
        else if (cell.type === 'inlineStr') v = cell.inline;
        else if (cell.type === 'b') v = cell.raw === '1' ? 'TRUE' : 'FALSE';
        else if (cell.type === 'str') v = cellText(cell.raw);
        else if (cell.type !== 'e') { v = cell.raw; if (v && dateStyles[Number(cell.style)]) v = serialToIso(v, date1904) || v; }
        values[cell.c] = v;
        if (cell.formula) sheet.formulas.add(`${row.r}:${cell.c}`);
      }
      sheet.rows[row.r] = Array.from(values, (v) => v ?? '');
    }
    sheet.rows = Array.from(sheet.rows, (v) => v ?? []);
  }
  // Drop-down lists: either written out ("Yes,No") or pointing at cells that hold the choices.
  for (const sheet of sheets) {
    sheet.lists = [];
    for (const raw of sheet.rawLists) {
      const values = listValues(raw.formula, sheet, sheets, names);
      const ranges = raw.sqref.split(/\s+/).map((r) => { const [a, b = a] = r.split(':').map(parseRef); return a && b ? { a, b } : null; }).filter(Boolean);
      if (values.length && ranges.length) sheet.lists.push({ ranges, values });
    }
    delete sheet.rawLists;
  }
  return { sheets, workbookPath };
}
/**
 * edits: [{ sheet, row, column, text }], all indexes from 0.
 * review: optional string[][] added as a new last sheet.
 * Returns { bytes, skipped: [{ ...edit, why }] }.
 */
export function patchXlsx(bytes, edits, { review = null, reviewName = 'Answer review' } = {}) {
  const files = unzip(bytes);
  const book = readXlsx(bytes);
  const rels = relationships(files, book.workbookPath);
  const stylesPath = rels.list.find((x) => x.type.endsWith('/styles'))?.target;
  const textStyles = new TextStyles(stylesPath && files[stylesPath] ? decodeText(files[stylesPath]) : '');
  const skipped = [];

  const bySheet = new Map();
  for (const e of edits) { if (!bySheet.has(e.sheet)) bySheet.set(e.sheet, []); bySheet.get(e.sheet).push(e); }
  for (const [index, list] of bySheet) {
    const sheet = book.sheets[index];
    const xml = decodeText(files[sheet.path]);
    const scan = scanSheet(xml); const p = scan.prefix;
    const rows = new Map(scan.rows.map((r) => [r.r, r]));
    const changes = [];
    const perRow = new Map(); const taken = new Set();
    for (const e of list) {
      let { row, column } = e;
      const merge = scan.merges.find((m) => row >= m.a.r && row <= m.b.r && column >= m.a.c && column <= m.b.c);
      // Only the first cell of a merged block is visible, so the text has to go there.
      if (merge) { row = merge.a.r; column = merge.a.c; }
      const existing = rows.get(row)?.cells.find((c) => c.c === column);
      const fail = (why) => skipped.push({ ...e, why });
      if (e.text.length > MAX_CELL) fail(`The text is longer than the ${MAX_CELL} characters a cell can hold`);
      else if (merge && merge.a.r !== e.row) fail('The answer cell is merged with a row above it');
      else if (merge && e.avoid?.includes(column)) fail('The answer cell is merged with the question');
      else if (existing?.formula) fail('The answer cell holds a formula');
      else if (taken.has(`${row}:${column}`)) fail('Another answer already uses this merged cell');
      else if (!rows.has(row)) fail('The row was not found in the sheet');
      else { taken.add(`${row}:${column}`); if (!perRow.has(row)) perRow.set(row, []); perRow.get(row).push({ column, text: e.text, existing }); }
    }
    for (const [r, cells] of perRow) {
      const row = rows.get(r);
      let added = '';
      for (const { column, text, existing } of cells.sort((a, b) => a.column - b.column)) {
        const base = existing?.style ?? attr(row.attrs, 's') ?? scan.columnStyles.find((s) => column >= s.min && column <= s.max)?.style;
        const cell = inlineCell(p, column, r, text, looksLikeFormula(text) ? textStyles.quoted(base) : base);
        if (existing) changes.push({ start: existing.start, end: existing.end, text: cell });
        else if (row.self) added += cell;
        else {
          const next = row.cells.find((c) => c.c > column);
          const at = next ? next.start : row.bodyEnd;
          changes.push({ start: at, end: at, text: cell, order: column });
        }
      }
      if (row.self && added) {
        const open = xml.slice(row.start, row.openEnd).replace(/\s*\/>$/, '>');
        changes.push({ start: row.start, end: row.end, text: `${open}${added}</${p}row>` });
      }
    }
    changes.sort((a, b) => a.start - b.start || a.end - b.end || (a.order ?? 0) - (b.order ?? 0));
    let out = ''; let at = 0;
    for (const c of changes) { out += xml.slice(at, c.start) + c.text; at = c.end; }
    files[sheet.path] = strToU8(asUtf8(out + xml.slice(at)));
  }

  if (review) addSheet(files, book, rels, review, reviewName, textStyles);
  if (textStyles.changed) files[stylesPath] = strToU8(asUtf8(textStyles.xml()));
  return { bytes: zipSync(files, { level: 6 }), skipped };
}
export const asUtf8 = (xml) => xml.replace(/^\ufeff/, '').replace(/^(<\?xml[^>]*encoding=["'])[^"']+/, '$1UTF-8');

function inlineCell(p, column, row, text, style) {
  const s = style !== undefined && style !== null ? ` s="${style}"` : '';
  if (text === '') return `<${p}c r="${columnName(column)}${row + 1}"${s}/>`;
  return `<${p}c r="${columnName(column)}${row + 1}"${s} t="inlineStr"><${p}is><${p}t xml:space="preserve">${writeText(text)}</${p}t></${p}is></${p}c>`;
}

/**
 * Text cells are never run as formulas. The "quote prefix" flag (the leading apostrophe in Excel) also
 * keeps them as text if somebody edits the cell later, so it is added for text such as "=1+1".
 */
class TextStyles {
  constructor(xml) {
    this.source = xml; this.made = new Map(); this.extra = []; this.list = []; this.changed = false;
    let inside = false; let open = null;
    for (const t of tags(xml)) {
      if (t.name === 'cellXfs') { inside = !t.close; if (t.close) this.end = t.start; else this.open = t; }
      else if (t.name === 'xf' && inside) { if (t.close) { this.list.push(xml.slice(open.start, t.end)); } else if (t.self) this.list.push(xml.slice(t.start, t.end)); else open = t; }
    }
  }
  quoted(base) {
    const id = Number(base ?? 0);
    if (!this.list[id] || this.end === undefined) return base;
    if (!this.made.has(id)) {
      this.made.set(id, this.list.length + this.extra.length);
      this.extra.push(this.list[id].replace(/\squotePrefix\s*=\s*("[^"]*"|'[^']*')/, '').replace(/^(<[\w:.-]+)/, '$1 quotePrefix="1"'));
      this.changed = true;
    }
    return this.made.get(id);
  }
  xml() {
    const count = this.list.length + this.extra.length;
    const open = this.source.slice(this.open.start, this.open.end).replace(/\scount\s*=\s*("[^"]*"|'[^']*')/, ` count="${count}"`);
    return this.source.slice(0, this.open.start) + open + this.source.slice(this.open.end, this.end) + this.extra.join('') + this.source.slice(this.end);
  }
}

function addSheet(files, book, rels, rows, wanted, textStyles) {
  const names = new Set(book.sheets.map((s) => s.name.toLowerCase()));
  let name = wanted; for (let i = 2; names.has(name.toLowerCase()); i++) name = `${wanted} ${i}`;
  let n = 1; while (files[`xl/worksheets/sheet${n}.xml`] || files[`xl/worksheets/review${n}.xml`]) n++;
  const path = `xl/worksheets/review${n}.xml`;
  const wb = decodeText(files[book.workbookPath]);
  let root = null; let sheetsEnd = -1; let maxId = 0;
  for (const t of tags(wb)) {
    if (t.name === 'workbook' && !t.close) root = t;
    else if (t.name === 'sheets' && t.close) sheetsEnd = t.start;
    else if (t.name === 'sheet' && !t.close) maxId = Math.max(maxId, Number(attr(t.attrs, 'sheetId')) || 0);
  }
  const strict = root.attrs.includes('purl.oclc.org');
  const mainNs = strict ? 'http://purl.oclc.org/ooxml/spreadsheetml/main' : 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const relNs = strict ? 'http://purl.oclc.org/ooxml/officeDocument/relationships' : 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  let id = 1; while (rels.list.some((x) => x.id === `rIdReview${id}`)) id++;
  const p = root.prefix;
  files[book.workbookPath] = strToU8(asUtf8(`${wb.slice(0, sheetsEnd)}<${p}sheet xmlns:rel="${relNs}" name="${escapeXml(name)}" sheetId="${maxId + 1}" rel:id="rIdReview${id}"/>${wb.slice(sheetsEnd)}`));

  const relXml = decodeText(files[rels.path]);
  files[rels.path] = strToU8(asUtf8(insertBeforeClose(relXml, 'Relationships', (q) => `<${q}Relationship Id="rIdReview${id}" Type="${relNs}/worksheet" Target="/${path}"/>`)));
  const types = decodeText(files['[Content_Types].xml']);
  files['[Content_Types].xml'] = strToU8(asUtf8(insertBeforeClose(types, 'Types', (q) => `<${q}Override PartName="/${path}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)));

  const widths = [10, 8, 46, 46, 30, 14, 46, 28, 14, 9, 34, 46];
  const body = rows.map((cells, r) => `<row r="${r + 1}">${cells.map((v, c) => {
    const text = String(v ?? '').slice(0, MAX_CELL);
    return text ? inlineCell('', c, r, text, looksLikeFormula(text) ? textStyles.quoted(undefined) : undefined) : '';
  }).join('')}</row>`).join('');
  files[path] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="${mainNs}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${body}</sheetData></worksheet>`);
}
function insertBeforeClose(xml, name, make) {
  let at = -1; let prefix = '';
  for (const t of tags(xml)) if (t.close && t.name === name) { at = t.start; prefix = t.prefix; }
  return xml.slice(0, at) + make(prefix) + xml.slice(at);
}
