import test from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8 } from 'fflate';
import { writeCsv, looksLikeFormula, parseCsv, guard } from '../src/core/csv.js';
import { patchXlsx, readXlsx } from '../src/core/xlsx.js';
import { exportQuestionnaire, REVIEW_HEADER } from '../src/core/export.js';
import { saveSession, loadSession } from '../src/core/session.js';
import { openFile } from '../src/core/table.js';
import { sample, csvFile, questionsOf, workbook, parts, entry } from './helpers.mjs';

const RISKY = ['=1+1', '+SUM(A1)', '-cmd|x', '@SUM(A1)', '\t=1', '\r=1', ' =1', '\n=1', '\uff1d1+1', '=HYPERLINK("http://x","y")'];
const decide = (answer, comment = '', basis = null) => ({ state: 'accepted', answer, comment, basis });

test('formula text is recognised, plain numbers and words are not', () => {
  for (const s of RISKY) assert.ok(looksLikeFormula(s), JSON.stringify(s));
  for (const s of ['-5', '+3.2', '-10%', 'Yes', '', 'a=b', "'=1"]) assert.ok(!looksLikeFormula(s), s);
});
test('CSV export: no cell can start a formula, in answers or in the original text', () => {
  const f = csvFile('n.csv', 'Question,Answer\n"=1+1 is on?",\nIs it off?,\n');
  const { questions, map } = questionsOf(f);
  const d = new Map([[questions[0].id, decide('=cmd|calc')], [questions[1].id, decide('- Yes, "always"')]]);
  const out = exportQuestionnaire(f, [map], questions, d, new Map());
  const text = strFromU8(out.bytes);
  assert.deepEqual([...out.bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.deepEqual(parseCsv(text).rows, [['Question', 'Answer'], ["'=1+1 is on?", "'=cmd|calc"], ['Is it off?', '\'- Yes, "always"']]);
  for (const s of RISKY) assert.ok(!looksLikeFormula(parseCsv(writeCsv([[s]])).rows[0][0]));
  assert.equal(guard('fine'), 'fine');
});
test('CSV export keeps the separator and leaves unaccepted questions empty', () => {
  const f = csvFile('n.csv', 'Question;Answer;Comment\nIs it on?;;\nIs it off?;;\n');
  const { questions, map } = questionsOf(f);
  const out = exportQuestionnaire(f, [map], questions, new Map([[questions[0].id, decide('Yes', 'a;b')]]), new Map());
  assert.equal(strFromU8(out.bytes).replace(/^\ufeff/, ''), 'Question;Answer;Comment\r\nIs it on?;Yes;"a;b"\r\nIs it off?;;\r\n');
  assert.equal(out.name, 'n - answered.csv');
});
test('a questionnaire without an answer column gets one', () => {
  const f = csvFile('n.csv', 'No,Question\n1,Is it on?\n');
  const { questions, map } = questionsOf(f);
  const out = exportQuestionnaire(f, [map], questions, new Map([[questions[0].id, decide('Yes', 'Always')]]), new Map());
  assert.deepEqual(parseCsv(strFromU8(out.bytes)).rows, [['No', 'Question', 'Answer'], ['1', 'Is it on?', 'Yes\nAlways']]);
});

test('XLSX export changes only the answer cells', async () => {
  const f = await sample('new-tessaby-freight-review.xlsx');
  const { questions, map } = questionsOf(f, 1);
  const out = exportQuestionnaire(f, [null, map, null], questions, new Map([[questions[0].id, decide('Yes & <no>', 'é\nline two')]]), new Map());
  assert.deepEqual(out.skipped, []);
  const before = parts(f.bytes); const after = parts(out.bytes);
  assert.deepEqual(Object.keys(after), Object.keys(before));
  const changed = Object.keys(before).filter((k) => before[k] !== after[k]);
  assert.deepEqual(changed, ['xl/worksheets/sheet2.xml']);
  // Put the two cells back as they were: the sheet must be the same, byte for byte.
  const cell = (xml, ref) => xml.match(new RegExp(`<c r="${ref}"[^>]*?(?:/>|>.*?</c>)`, 's'))[0];
  let sheet = after[changed[0]];
  for (const ref of ['C5', 'D5']) sheet = sheet.replace(cell(sheet, ref), () => cell(before[changed[0]], ref));
  assert.equal(sheet, before[changed[0]]);
  const again = readXlsx(out.bytes);
  assert.deepEqual(again.sheets[1].rows[4].slice(1), ['Is MFA enforced for staff who access production?', 'Yes & <no>', 'é\nline two']);
});
test('XLSX review copy adds one sheet with sources and scores; the copy to send does not', async () => {
  const f = await sample('new-tessaby-freight-review.xlsx');
  const { questions, map } = questionsOf(f, 1);
  const basis = { question: 'Old question?', source: 'old.csv, old, row 2', date: '2026-01-01', score: 88, matched: 'mfa', warnings: '' };
  const d = new Map([[questions[0].id, decide('Yes', '', basis)]]);
  const suggestions = new Map([[questions[1].id, { suggestions: [{ entry: entry('Past?', 'Yes'), score: 0.5, matched: [], traps: [{ why: 'Numbers' }], notes: [] }] }]]);
  const send = exportQuestionnaire(f, [null, map, null], questions, d, suggestions);
  const internal = exportQuestionnaire(f, [null, map, null], questions, d, suggestions, { internal: true });
  assert.equal(readXlsx(send.bytes).sheets.length, 3);
  assert.ok(!Object.values(parts(send.bytes)).some((x) => x.includes('old.csv')));
  const book = readXlsx(internal.bytes);
  assert.deepEqual(book.sheets.map((s) => s.name).slice(3), ['Answer review']);
  const rows = book.sheets[3].rows;
  assert.deepEqual(rows[0], REVIEW_HEADER);
  assert.deepEqual(rows[1].slice(5, 11), ['Accepted', 'Old question?', 'old.csv, old, row 2', '2026-01-01', '88', 'mfa']);
  assert.equal(rows[2][5], 'Not answered');
  assert.equal(rows[2][11], 'Numbers');
  assert.match(internal.name, /internal review/);
});
test('XLSX: formula-like text is written as text and marked to stay text', async () => {
  const f = await sample('new-tessaby-freight-review.xlsx');
  const { bytes } = patchXlsx(f.bytes, [{ sheet: 1, row: 4, column: 2, text: '=1+1' }, { sheet: 1, row: 5, column: 2, text: '=2' }]);
  const p = parts(bytes);
  assert.ok(!/<f[ >]/.test(p['xl/worksheets/sheet2.xml'].replace(/<formula1>/g, '')));
  const style = Number(p['xl/worksheets/sheet2.xml'].match(/<c r="C5" s="(\d+)" t="inlineStr">/)[1]);
  const xfs = p['xl/styles.xml'].match(/<cellXfs count="(\d+)">(.*?)<\/cellXfs>/s);
  const list = xfs[2].match(/<xf .*?(?:\/>|<\/xf>)/gs);
  assert.equal(Number(xfs[1]), style + 1);
  assert.match(xfs[2], /quotePrefix="1"[^>]*(?:>(?!.*<xf )|\/>$)/s);
  assert.ok(list.length >= style);
  assert.equal(readXlsx(bytes).sheets[1].rows[4][2], '=1+1');
});
test('XLSX: new cells go in the right order, and empty rows are opened up', () => {
  const bytes = workbook('<cols><col min="2" max="2" style="0"/></cols><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>q</t></is></c><c r="D1"><v>1</v></c></row><row r="2" ht="20"/></sheetData>');
  const out = patchXlsx(bytes, [{ sheet: 0, row: 0, column: 2, text: 'c' }, { sheet: 0, row: 0, column: 1, text: 'b' }, { sheet: 0, row: 1, column: 1, text: 'x' }, { sheet: 0, row: 0, column: 4, text: 'e' }]);
  const xml = parts(out.bytes)['xl/worksheets/sheet1.xml'];
  assert.deepEqual([...xml.matchAll(/<c r="(\w+)"/g)].map((m) => m[1]), ['A1', 'B1', 'C1', 'D1', 'E1', 'B2']);
  assert.match(xml, /<row r="2" ht="20"><c r="B2"/);
});
test('XLSX: cells that cannot take an answer are reported, not damaged', () => {
  const bytes = workbook('<sheetData><row r="1"><c r="A1"/><c r="B1"><f>1+1</f><v>2</v></c></row><row r="2"><c r="A2"/><c r="B2"/></row><row r="3"><c r="A3"/><c r="B3"/><c r="C3"/></row></sheetData><mergeCells count="2"><mergeCell ref="A2:B2"/><mergeCell ref="B3:C3"/></mergeCells>');
  const out = patchXlsx(bytes, [{ sheet: 0, row: 0, column: 1, text: 'x' }, { sheet: 0, row: 1, column: 1, text: 'y', avoid: [0] }, { sheet: 0, row: 2, column: 2, text: 'z', avoid: [0] }, { sheet: 0, row: 8, column: 1, text: 'w' }, { sheet: 0, row: 2, column: 0, text: 'a'.repeat(40000) }]);
  assert.deepEqual(out.skipped.map((s) => s.why.slice(0, 32)), ['The answer cell holds a formula', 'The answer cell is merged with t', 'The row was not found in the she', 'The text is longer than the 3276']);
  assert.deepEqual(readXlsx(out.bytes).sheets[0].rows[2], ['', 'z', '']);
});
test('XLSX: control characters and _x000A_ in an answer survive as safe text', () => {
  const bytes = workbook('<sheetData><row r="1"><c r="A1"/></row></sheetData>');
  const out = patchXlsx(bytes, [{ sheet: 0, row: 0, column: 0, text: 'a\u0000b _x000A_ ]]> \ud800' }]);
  assert.equal(readXlsx(out.bytes).sheets[0].rows[0][0], 'ab _x000A_ ]]> ');
});

test('a session file restores files, choices, answers and settings', async () => {
  const file = await sample('new-tessaby-freight-review.xlsx'); const old = csvFile('p.csv', 'Question,Answer\nIs it on?,Yes\n');
  const map = { headerRow: 0, question: 0, answer: 1, comment: -1, date: -1 };
  const sheet = { use: true, date: '2026-01-01', includeHeadings: false, map };
  const state = { past: [{ file: old, sheets: [sheet] }], fresh: { file, sheets: [sheet, sheet, sheet] }, settings: { maxMonths: 6, watch: 'x', synonyms: 'a = b' },
    decisions: new Map([['1:4', { state: 'accepted', question: 'Q?', answer: 'Yes', comment: 'c', edited: true, basis: { question: 'o', source: 's', date: '', score: 90, matched: 'm', warnings: '' } }]]) };
  const back = loadSession(saveSession(state), openFile);
  assert.deepEqual(back.settings, state.settings);
  assert.deepEqual([...back.decisions], [...state.decisions]);
  assert.deepEqual(back.fresh.file.bytes, file.bytes);
  assert.deepEqual(back.past[0].sheets[0], sheet);
});
test('a damaged session file is refused', async () => {
  for (const text of ['x', '{}', '{"format":"answeredbefore-session","version":9}', '{"format":"answeredbefore-session","version":1,"past":[{}],"decisions":[]}', '{"format":"answeredbefore-session","version":1}']) assert.throws(() => loadSession(text, openFile), /session/, text);
  const s = loadSession('{"format":"answeredbefore-session","version":1,"past":[],"decisions":[["0:1",{"state":"accepted","answer":""}],["0:2",{"state":"draft","answer":"x"}]]}', openFile);
  assert.equal(s.decisions.size, 0);
});
