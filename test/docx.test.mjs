// Writing answers back into Word tables.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { strToU8, strFromU8, unzipSync, zipSync } from 'fflate';
import { readDocx, patchDocx } from '../src/core/docx.js';
import { openFile, guessColumns } from '../src/core/table.js';
import { exportQuestionnaire } from '../src/core/export.js';
import { tags } from '../src/core/xlsx.js';
import { questionsOf } from './helpers.mjs';

const docx = (body) => zipSync({ '[Content_Types].xml': strToU8('<Types/>'), 'word/document.xml': strToU8(`<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"><w:body>${body}</w:body></w:document>`), 'word/styles.xml': strToU8('<w:styles/>') });
const xmlOf = (bytes) => strFromU8(unzipSync(bytes)['word/document.xml']);
const para = (text) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
const tc = (inner, props = '') => `<w:tc><w:tcPr>${props}</w:tcPr>${inner}</w:tc>`;
const row = (...cells) => `<w:tr>${cells.join('')}</w:tr>`;
const one = (answerCell) => docx(`<w:tbl>${row(tc(para('Question')), tc(para('Answer')))}${row(tc(para('Is it on?')), answerCell)}</w:tbl>`);
const fill = (bytes, text = 'Yes', more = {}) => patchDocx(bytes, [{ sheet: 0, row: 1, column: 1, text, avoid: [0], ...more }]);
/** Fails if an element is closed in the wrong order. */
function wellFormed(xml) {
  const open = [];
  for (const t of tags(xml)) { const n = t.prefix + t.name; if (t.close) assert.equal(open.pop(), n); else if (!t.self) open.push(n); }
  assert.deepEqual(open, []);
}
const field = (props, content) => `<w:sdt><w:sdtPr>${props}</w:sdtPr><w:sdtContent>${content}</w:sdtContent></w:sdt>`;
const hint = '<w:r><w:rPr><w:rStyle w:val="PlaceholderText"/></w:rPr><w:t>Click or tap here to enter text.</w:t></w:r>';

test('Word export: answers go into the cells and the rest of the file is untouched', async () => {
  const bytes = new Uint8Array(await readFile(new URL('./fixtures/brindlewick-review.docx', import.meta.url)));
  const f = openFile('review.docx', bytes);
  const a = questionsOf(f, 0); const b = questionsOf(f, 1);
  const accepted = (answer, comment = '') => ({ state: 'accepted', answer, comment, basis: null });
  const d = new Map([[a.questions[0].id, accepted('Yes', 'Keys <hardware> & codes')], [b.questions[0].id, accepted('=4 hours', 'Tested')]]);
  const out = exportQuestionnaire(f, [a.map, b.map], [...a.questions, ...b.questions], d, new Map());
  assert.equal(out.name, 'review - answered.docx');
  assert.deepEqual(out.skipped, []);
  const [one, two] = readDocx(out.bytes);
  assert.deepEqual(one.rows[1], ['1', 'Is MFA enforced for staff who access production?', 'Yes', 'Keys <hardware> & codes']);
  assert.deepEqual(one.rows[2], f.sheets[0].rows[2]);
  // The second table has no comment column, so the comment follows the answer.
  assert.equal(two.rows[1][2], '=4 hours\nTested');
  const before = unzipSync(bytes); const after = unzipSync(out.bytes);
  assert.deepEqual(Object.keys(after), Object.keys(before));
  for (const name of Object.keys(before)) if (name !== 'word/document.xml') assert.deepEqual(after[name], before[name], name);
  wellFormed(xmlOf(out.bytes));
});
test('Word export: the review copy is a separate CSV, so sources never end up in the document', async () => {
  const f = openFile('r.docx', one(tc('<w:p/>'))); const q = questionsOf(f);
  const out = exportQuestionnaire(f, [q.map], q.questions, new Map(), new Map(), { internal: true });
  assert.equal(out.name, 'r - internal review.csv');
});
test('Word export: the cell keeps its paragraph and text formatting', () => {
  const pPr = '<w:pPr><w:jc w:val="center"/></w:pPr>'; const rPr = '<w:rPr><w:i/></w:rPr>';
  const xml = xmlOf(fill(one(tc(`<w:p>${pPr}<w:r>${rPr}<w:t>old</w:t></w:r></w:p><w:p><w:r><w:t>more</w:t></w:r></w:p>`, '<w:shd w:fill="EEEEEE"/>')), 'a\tb\nc').bytes);
  assert.ok(xml.includes(`<w:shd w:fill="EEEEEE"/></w:tcPr><w:p>${pPr}<w:r>${rPr}<w:t xml:space="preserve">a</w:t><w:tab/><w:t xml:space="preserve">b</w:t><w:br/><w:t xml:space="preserve">c</w:t></w:r></w:p></w:tc>`));
  assert.ok(!xml.includes('old') && !xml.includes('more'));
  const mark = xmlOf(fill(one(tc('<w:p><w:pPr><w:rPr><w:b/></w:rPr></w:pPr></w:p>'))).bytes);
  assert.ok(mark.includes('</w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t'));
});
test('Word export: bookmarks and review comments on the cell survive', () => {
  const xml = xmlOf(fill(one(tc('<w:p><w:bookmarkStart w:id="1" w:name="x"/><w:commentRangeStart w:id="2"/><w:r><w:t>?</w:t></w:r><w:commentRangeEnd w:id="2"/><w:r><w:commentReference w:id="2"/></w:r><w:bookmarkEnd w:id="1"/></w:p>'))).bytes);
  assert.match(xml, /<w:p><w:bookmarkStart[^>]*\/><w:commentRangeStart[^>]*\/><w:r><w:t[^>]*>Yes<\/w:t><\/w:r><w:commentRangeEnd[^>]*\/><w:r><w:commentReference[^>]*\/><\/w:r><w:bookmarkEnd[^>]*\/><\/w:p>/);
});
test('Word form fields: placeholder text is not read as an answer, and the field is kept when filled in', () => {
  const inline = one(tc(`<w:p>${field('<w:rPr><w:b/></w:rPr><w:showingPlcHdr/><w:text/>', hint)}</w:p>`));
  assert.deepEqual(readDocx(inline)[0].rows[1], ['Is it on?', '']);
  const xml = xmlOf(fill(inline, 'Yes\nalways').bytes);
  assert.ok(xml.includes(field('<w:rPr><w:b/></w:rPr><w:text/>', '<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">Yes always</w:t></w:r>')));
  const block = fill(one(tc(field('<w:showingPlcHdr/>', `<w:p>${hint}</w:p>`)))).bytes;
  assert.ok(xmlOf(block).includes(field('', '<w:p><w:r><w:t xml:space="preserve">Yes</w:t></w:r></w:p>')));
  const around = one(field('<w:showingPlcHdr/><w:text w:multiLine="1"/>', tc(`<w:p>${hint}</w:p>`)));
  assert.deepEqual(readDocx(around)[0].rows[1], ['Is it on?', '']);
  const filled = fill(around, 'Yes\nalways').bytes;
  assert.deepEqual(readDocx(filled)[0].rows[1], ['Is it on?', 'Yes\nalways']);
  assert.ok(!xmlOf(filled).includes('showingPlcHdr'));
  for (const b of [block, filled]) wellFormed(xmlOf(b));
});
test('Word form fields: a drop-down list gives its choices and accepts nothing else', () => {
  const list = (kind) => one(tc(`<w:p>${field(`<w:showingPlcHdr/><w:${kind}><w:listItem w:value="Choose an item."/><w:listItem w:displayText="Yes" w:value="1"/><w:listItem w:value="No"/></w:${kind}>`, hint)}</w:p>`));
  const f = openFile('a.docx', list('dropDownList')); const [q] = questionsOf(f).questions;
  assert.deepEqual([q.options, q.listOnly, q.existing], [['Yes', 'No'], true, '']);
  assert.deepEqual(readDocx(fill(f.bytes, 'yes').bytes)[0].rows[1], ['Is it on?', 'Yes']);
  const off = fill(f.bytes, 'Mostly');
  assert.match(off.skipped[0].why, /not one of the choices/);
  assert.equal(xmlOf(off.bytes), xmlOf(f.bytes));
  const combo = list('comboBox');
  assert.equal(questionsOf(openFile('a.docx', combo)).questions[0].listOnly, false);
  assert.deepEqual(fill(combo, 'Mostly').skipped, []);
});
test('Word export: cells that cannot be filled safely are left alone and reported', () => {
  const cases = [
    [tc('<w:p/>', '<w:vMerge/>'), /merged with a row above/],
    [tc(`<w:tbl>${row(tc(para('x')))}</w:tbl><w:p/>`), /another table/],
    [tc('<w:p><w:r><w:drawing/></w:r></w:p>'), /picture/],
    [tc('<w:p><w:ins w:id="1"><w:r><w:t>x</w:t></w:r></w:ins></w:p>'), /tracked changes/],
    [tc('<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r></w:p>'), /old-style form field/],
    [tc(`<w:p>${field('<w14:checkbox/>', '')}</w:p>`), /tick box/],
    [tc(`<w:p>${field('<w:date/>', hint)}</w:p>`), /tick box or a date/],
    [tc(`<w:p>${field('<w:text/>', hint)}${field('<w:text/>', hint)}</w:p>`), /more than one form field/],
    [tc(`<w:p>${field('<w:lock w:val="sdtContentLocked"/><w:text/>', hint)}</w:p>`), /locked/],
    [tc(`<w:p>${field('<w:dataBinding w:xpath="/a"/><w:text/>', hint)}</w:p>`), /linked to other data/],
  ];
  for (const [cell, why] of cases) {
    const bytes = one(cell); const out = fill(bytes);
    assert.equal(out.skipped.length, 1, String(why)); assert.match(out.skipped[0].why, why);
    assert.equal(xmlOf(out.bytes), xmlOf(bytes), String(why));
  }
  const wide = docx(`<w:tbl>${row(tc(para('Question')), tc(para('Answer')))}${row(tc(para('Is it on?'), '<w:gridSpan w:val="2"/>'))}${row(tc(para('Short row')))}</w:tbl>`);
  const out = patchDocx(wide, [1, 2].map((r) => ({ sheet: 0, row: r, column: 1, text: 'Yes', avoid: [0] })));
  assert.match(out.skipped[0].why, /merged with the question/);
  assert.match(out.skipped[1].why, /no answer cell/);
});
test('Word export: a start of a merged block is filled, and a row that starts late keeps its columns', () => {
  assert.deepEqual(fill(one(tc('<w:p/>', '<w:vMerge w:val="restart"/>'))).skipped, []);
  const late = docx(`<w:tbl>${row(tc(para('Ref')), tc(para('Question')), tc(para('Answer')))}<w:tr><w:trPr><w:gridBefore w:val="1"/></w:trPr>${tc(para('Is it on?'))}${tc('<w:p/>')}</w:tr></w:tbl>`);
  assert.deepEqual(readDocx(late)[0].rows[1], ['', 'Is it on?', '']);
  assert.deepEqual(readDocx(fill(late, 'Yes', { column: 2, avoid: [1] }).bytes)[0].rows[1], ['', 'Is it on?', 'Yes']);
});
test('Word export: a table without an answer column gets one, and stays as wide as it was', () => {
  const w = (n) => `<w:tcW w:w="${n}" w:type="dxa"/>`;
  const bytes = docx(`<w:tbl><w:tblGrid><w:gridCol w:w="1000"/><w:gridCol w:w="7000"/></w:tblGrid>${row(tc(para('Ref'), w(1000)), tc(para('Question'), `${w(7000)}<w:shd w:fill="DDDDDD"/>`))}${row(tc(para('1'), w(1000)), tc(para('Do you use MFA for every login?'), w(7000)))}${row(tc(para('2'), w(1000)), tc(para('Do you test your backups each year?'), w(7000)))}</w:tbl>`);
  const f = openFile('n.docx', bytes); const q = questionsOf(f);
  assert.equal(q.map.answer, -1);
  const out = exportQuestionnaire(f, [q.map], q.questions, new Map([[q.questions[0].id, { state: 'accepted', answer: 'Yes', comment: '', basis: null }]]), new Map());
  assert.deepEqual(out.skipped, []);
  assert.deepEqual(readDocx(out.bytes)[0].rows, [['Ref', 'Question', 'Answer'], ['1', 'Do you use MFA for every login?', 'Yes'], ['2', 'Do you test your backups each year?', '']]);
  const xml = xmlOf(out.bytes); wellFormed(xml);
  assert.deepEqual([...xml.matchAll(/<w:gridCol w:w="(\d+)"/g)].map((m) => Number(m[1])), [750, 5250, 2000]);
  assert.ok(xml.includes('<w:tcW w:w="2000" w:type="dxa"/><w:shd w:fill="DDDDDD"/></w:tcPr>'));
});
test('Word reading: text boxes are not read twice, and a title table with one row is skipped', () => {
  const bytes = docx(`<w:tbl>${row(tc(para('Cover')), tc(para('page')))}</w:tbl><w:tbl>${row(tc(para('Question')), tc(para('Answer')))}${row(tc('<w:p><w:r><mc:AlternateContent><mc:Choice><w:t>Is it on?</w:t></mc:Choice><mc:Fallback><w:t>Is it on?</w:t></mc:Fallback></mc:AlternateContent></w:r></w:p>'), tc('<w:p/>'))}</w:tbl>`);
  assert.deepEqual(readDocx(bytes)[0].rows, [['Question', 'Answer'], ['Is it on?', '']]);
  // Writing uses the same table numbers as reading.
  assert.deepEqual(readDocx(fill(bytes).bytes)[0].rows[1], ['Is it on?', 'Yes']);
  assert.equal(guessColumns(readDocx(bytes)[0].rows).answer, 1);
});
