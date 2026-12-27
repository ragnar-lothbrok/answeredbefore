// Reads the tables of a Word (.docx) file as sheets of rows. It does not write Word files.
import { tags, attr, cellText, unzip, FileProblem } from './xlsx.js';
import { decodeText } from './csv.js';

/** Returns [{ name, hidden, rows }], one per table that is not inside another table. */
export function readDocx(bytes) {
  const files = unzip(bytes, '.docx');
  const part = files['word/document.xml'];
  if (!part) throw new FileProblem('No document was found inside this file.');
  const xml = decodeText(part);
  const tables = []; const open = [];
  let textFrom = -1;
  const cell = () => { const t = open[open.length - 1]; return t?.row?.[t.row.length - 1]; };
  const add = (text) => { const c = cell(); if (c && !c.closed) c.text += text; };
  for (const t of tags(xml)) {
    if (t.prefix !== 'w:') continue;
    if (t.name === 'tbl') {
      if (!t.close) { if (!t.self) open.push({ rows: [], row: null }); continue; }
      const done = open.pop(); if (!done) continue;
      const rows = done.rows.map((r) => r.flatMap((c) => [c.text.replace(/[ \t]+\n/g, '\n').trim(), ...Array(c.span - 1).fill('')]));
      // A table inside a cell becomes text in that cell.
      if (open.length) add(`${rows.map((r) => r.filter(Boolean).join(' | ')).filter(Boolean).join('\n')}\n`);
      else tables.push(rows);
    } else if (!open.length) continue;
    else if (t.name === 'tr') { const table = open[open.length - 1]; if (t.close) table.row = null; else if (!t.self) { table.row = []; table.rows.push(table.row); } }
    else if (t.name === 'tc') { const table = open[open.length - 1]; if (!table.row) continue; if (t.close) { const c = cell(); if (c) c.closed = true; } else if (!t.self) table.row.push({ text: '', span: 1, closed: false }); }
    else if (t.name === 'gridSpan' && !t.close) { const c = cell(); if (c && !c.closed) c.span = Math.max(1, Math.min(60, Number(attr(t.attrs, 'w:val')) || 1)); }
    else if (t.name === 'p' && t.close) add('\n');
    else if ((t.name === 'br' || t.name === 'cr') && !t.close) add('\n');
    else if (t.name === 'tab' && !t.close) add(' ');
    else if (t.name === 't' && !t.self) { if (t.close) { if (textFrom >= 0) add(cellText(xml.slice(textFrom, t.start))); textFrom = -1; } else textFrom = t.end; }
  }
  const sheets = tables.filter((rows) => rows.length > 1 && rows.some((r) => r.length > 1)).map((rows, i) => ({ name: `Table ${i + 1}`, hidden: false, rows }));
  if (!sheets.length) throw new FileProblem('No tables were found in this Word file. Only questionnaires laid out as a table can be read.');
  return sheets;
}
