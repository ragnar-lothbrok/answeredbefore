import test from 'node:test';
import assert from 'node:assert/strict';
import { strToU8, zipSync } from 'fflate';
import { parseCsv, decodeText, sniffDelimiter } from '../src/core/csv.js';
import { readXlsx } from '../src/core/xlsx.js';
import { openFile, guessColumns } from '../src/core/table.js';
import { parseDate, serialToIso, monthsBetween } from '../src/core/dates.js';
import { sample, csvFile, workbook, answersOf, questionsOf } from './helpers.mjs';

test('CSV: quotes, line breaks inside cells, doubled quotes and CRLF', () => {
  assert.deepEqual(parseCsv('a,"b, ""c""\nd"\r\n1,\r\n').rows, [['a', 'b, "c"\nd'], ['1', '']]);
  assert.equal(parseCsv('a,"b').unclosedQuote, true);
});
test('CSV: other separators are found', () => {
  assert.equal(sniffDelimiter('Question;Answer\nIs a, b and c on?;Yes\n'), ';');
  assert.equal(sniffDelimiter('Question\tAnswer\nx\ty'), '\t');
  assert.equal(sniffDelimiter('Question,Answer\n"a;b",Yes'), ',');
  assert.equal(sniffDelimiter('Question\nOne column'), ',');
});
test('CSV: UTF-8 with BOM, UTF-16 and Windows-1252 text', () => {
  assert.equal(parseCsv(decodeText(strToU8('\ufeffcafé,1'))).rows[0][0], 'café');
  assert.equal(decodeText(new Uint8Array([0xff, 0xfe, 0x41, 0, 0xe9, 0])), 'Aé');
  assert.equal(decodeText(new Uint8Array([0x63, 0xe9])), 'cé');
});
test('XLSX: several sheets, dates and merged cells from a file made by another program', async () => {
  const f = await sample('past-orrenfield-bank-2026.xlsx');
  assert.deepEqual(f.sheets.map((s) => s.name), ['Access', 'Data']);
  const e = answersOf(f);
  assert.equal(e.length, 14);
  assert.deepEqual([e[0].answer, e[0].date, e[0].source.row], ['Yes', '2026-09-14', 2]);
  const fresh = await sample('new-tessaby-freight-review.xlsx');
  assert.equal(fresh.sheets.length, 3);
  assert.equal(questionsOf(fresh, 1).questions.length, 8);
  assert.equal(questionsOf(fresh, 2).questions.length, 11);
});
test('XLSX: shared, rich, phonetic and escaped text, booleans, errors and cells without a position', () => {
  const bytes = workbook('<sheetData><row><c t="s"><v>0</v></c><c t="s"><v>1</v></c><c t="b"><v>1</v></c><c t="e"><v>#REF!</v></c><c t="str"><f>A1</f><v>x &lt; y</v></c></row><row r="4"><c r="C4" t="inlineStr"><is><t>a_x000A_b &#x20AC;</t></is></c></row></sheetData>',
    { shared: '<si><t>one</t></si><si><r><t>tw</t></r><r><t xml:space="preserve">o </t></r><rPh sb="0" eb="1"><t>zz</t></rPh></si>' });
  const { sheets } = readXlsx(bytes);
  assert.equal(sheets[0].name, 'Q & A');
  assert.deepEqual(sheets[0].rows[0], ['one', 'two ', 'TRUE', '', 'x < y']);
  assert.deepEqual(sheets[0].rows[3], ['', '', 'a\nb €']);
});
test('XLSX: prefixed tags and both date systems', () => {
  const styles = '<numFmts><numFmt numFmtId="170" formatCode="dd/mm/yyyy"/><numFmt numFmtId="171" formatCode="0.0&quot; days&quot;"/></numFmts><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="170"/><xf numFmtId="171"/></cellXfs>';
  const sheet = '<x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheetData><x:row r="1"><x:c r="A1" s="1"><x:v>45658</x:v></x:c><x:c r="B1" s="2"><x:v>45658</x:v></x:c></x:row></x:sheetData></x:worksheet>';
  assert.deepEqual(readXlsx(workbook(sheet, { styles })).sheets[0].rows[0], ['2025-01-01', '45658']);
  assert.equal(readXlsx(workbook(sheet, { styles, workbookPr: '<workbookPr date1904="1"/>' })).sheets[0].rows[0][0], '2029-01-02');
});
test('files that cannot be opened say why', () => {
  assert.throws(() => openFile('a.xlsx', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])), /password protected/);
  assert.throws(() => openFile('a.xlsx', strToU8('hello')), /does not look like/);
  assert.throws(() => openFile('a.xlsx', strToU8('PK\u0003\u0004broken')), /damaged|No workbook/);
  assert.throws(() => openFile('a.xlsx', zipSync({ 'a.txt': strToU8('x') })), /No workbook/);
  assert.throws(() => openFile('a.pdf', strToU8('x')), /Only \.xlsx/);
  assert.throws(() => openFile('a.csv', strToU8(' \n')), /empty/);
});
test('columns are found by their headings, below a title and with ID columns around', () => {
  const rows = [['Supplier review'], [], ['Question ID', 'Question', 'Response type', 'Vendor response', 'Additional comments', 'Last updated'], ['1', 'Is it on?', 'Y/N', 'Yes', '', '']];
  assert.deepEqual(guessColumns(rows), { headerRow: 2, question: 1, answer: 3, comment: 4, date: 5 });
  assert.deepEqual(guessColumns([['Is it on?', 'Yes'], ['Is it off?', 'No']]), { headerRow: -1, question: 0, answer: 1, comment: -1, date: -1 });
  assert.equal(guessColumns([['Security question', 'Answer date', 'Answer']]).answer, 2);
});
test('section headings are left out of the questions, short requests are kept', () => {
  const { questions, headings } = questionsOf(csvFile('n.csv', 'Question,Answer\nAccess control,\nState your RTO,\nIs it on?,\n'));
  assert.deepEqual(headings.map((h) => h.question), ['Access control']);
  assert.equal(questions.length, 2);
});
test('rows without an answer are counted, and a comment alone is used as the answer', () => {
  const e = answersOf(csvFile('p.csv', 'Question,Answer,Comment\nA one?,,\nB two?,,We do this\n'));
  assert.deepEqual(e.map((x) => [x.question, x.answer]), [['B two?', 'We do this']]);
});
test('dates in common forms, with the older reading when day and month are unclear', () => {
  const same = { '2025-03-04': '2025-03-04', '4 Mar 2025': '2025-03-04', 'March 4, 2025': '2025-03-04', '25/12/2025': '2025-12-25', '12/25/2025': '2025-12-25', 'Mar 2025': '2025-03-01', 2024: '2024-01-01', '31/02/2025': null, soon: null };
  for (const [text, want] of Object.entries(same)) assert.equal(parseDate(text).date, want, text);
  assert.deepEqual(parseDate('03/04/2025'), { date: '2025-03-04', unclear: true });
  assert.equal(serialToIso(45658.75), '2025-01-01');
  assert.equal(monthsBetween('2025-01-31', '2026-01-30'), 11);
});
