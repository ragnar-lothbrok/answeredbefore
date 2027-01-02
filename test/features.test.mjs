// Answer library, drop-down lists, protected session files, two-part questions and Word tables.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { strToU8, zipSync } from 'fflate';
import { buildLibrary, LIBRARY_HEADER } from '../src/core/library.js';
import { fitToOptions, joinParts } from '../src/core/options.js';
import { writeCsv, unguard } from '../src/core/csv.js';
import { openFile, guessColumns, readAnswers, optionsAt } from '../src/core/table.js';
import { readXlsx } from '../src/core/xlsx.js';
import { readDocx } from '../src/core/docx.js';
import { createMatcher, suggest } from '../src/core/match.js';
import { splitScope } from '../src/core/traps.js';
import { saveSession, loadSession, protectSession, unlockSession, isProtected, MIN_PASSPHRASE } from '../src/core/session.js';
import { DEFAULT_SYNONYMS } from '../src/core/synonyms.js';
import { sample, csvFile, questionsOf, answersOf, workbook, entry } from './helpers.mjs';

const options = { now: '2026-12-01', maxMonths: 12 };
const accepted = (answer, comment = '') => ({ state: 'accepted', answer, comment, basis: null });
const question = (id, text, row) => ({ id, sheet: 0, sheetName: 'New', row, question: text });

// ---------- answer library ----------
test('library: accepted answers replace older ones for the same question and carry today\'s date', () => {
  const past = [entry('1.2 Do you use a WAF?', 'No', { date: '2025-01-01' }), entry('Is data encrypted?', 'Yes', { date: '2026-02-02' })];
  const qs = [question('0:1', 'Do you use a WAF?', 1), question('0:2', 'Do you have a zoo?', 2), question('0:3', 'Not accepted?', 3)];
  const lib = buildLibrary(past, qs, new Map([['0:1', accepted('Yes', 'Since March')], ['0:2', accepted('No')]]), { today: '2026-12-27', fileName: 'new.csv' });
  assert.deepEqual(lib.rows, [LIBRARY_HEADER,
    ['Is data encrypted?', 'Yes', '', '2026-02-02', 'a.csv, a, row 2'],
    ['Do you use a WAF?', 'Yes', 'Since March', '2026-12-27', 'new.csv, New, row 2'],
    ['Do you have a zoo?', 'No', '', '2026-12-27', 'new.csv, New, row 3']]);
  assert.deepEqual([lib.added, lib.replaced, lib.merged, lib.total], [2, 1, 0, 3]);
});
test('library: the same answer in two files is kept once, and past answers that disagree are both kept', () => {
  const past = [entry('Do you use a WAF?', 'Yes', { date: '2025-01-01' }), entry('Do you use a WAF?', 'yes', { date: '2026-05-05' }), entry('Do you use a WAF?', 'No', { date: '2026-06-06' })];
  const lib = buildLibrary(past, [], new Map(), { today: '2026-12-27', fileName: '' });
  assert.deepEqual(lib.rows.slice(1).map((r) => [r[1], r[3]]), [['yes', '2026-05-05'], ['No', '2026-06-06']]);
  assert.equal(lib.merged, 1);
});
test('library: the file opens again as a past questionnaire, with formula-like text intact', () => {
  const lib = buildLibrary([entry('Is it on?', '- Yes, always', { comment: '=not a formula', date: '2026-03-03' })], [], new Map(), { today: '2026-12-27', fileName: '' });
  const text = writeCsv(lib.rows);
  assert.ok(text.includes("'- Yes, always") && text.includes("'=not a formula"));
  const file = openFile('answer-library.csv', strToU8(text));
  assert.deepEqual(guessColumns(file.sheets[0].rows), { headerRow: 0, question: 0, answer: 1, comment: 2, date: 3 });
  const [e] = answersOf(file);
  assert.deepEqual([e.question, e.answer, e.comment, e.date], ['Is it on?', '- Yes, always', '=not a formula', '2026-03-03']);
  assert.equal(unguard("'tis fine"), "'tis fine");
});

// ---------- drop-down lists ----------
test('drop-down: lists are read from the sheet, written out or pointing at cells', async () => {
  const f = await sample('new-tessaby-freight-review.xlsx');
  const { questions } = questionsOf(f, 1);
  assert.deepEqual(questions[0].options, ['Yes', 'No', 'Not applicable']);
  assert.equal(questions[0].hasComment, true);
  assert.equal(optionsAt(f.sheets[1], 4, 1), null);
  const bytes = workbook('<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Fully</t></is></c><c r="B1" t="inlineStr"><is><t>Partly</t></is></c></row></sheetData><dataValidations count="3"><dataValidation type="list" sqref="C2:C9 E4"><formula1>$A$1:$B$1</formula1></dataValidation><dataValidation type="list" sqref="D2"><formula1>\'Q &amp; A\'!$A$1</formula1></dataValidation><dataValidation type="whole" sqref="F2"><formula1>1</formula1></dataValidation><dataValidation type="list" sqref="G2"><formula1>Missing!$A$1</formula1></dataValidation></dataValidations>');
  const sheet = readXlsx(bytes).sheets[0];
  assert.deepEqual(optionsAt(sheet, 3, 2), ['Fully', 'Partly']);
  assert.deepEqual(optionsAt(sheet, 3, 4), ['Fully', 'Partly']);
  assert.deepEqual(optionsAt(sheet, 1, 3), ['Fully']);
  assert.equal(optionsAt(sheet, 1, 5), null);
  assert.equal(optionsAt(sheet, 1, 6), null);
  assert.equal(questionsOf(csvFile('n.csv', 'Question,Answer\nIs it on?,\n')).questions[0].options, null);
});
test('drop-down: a past answer is cut to the matching choice and the rest goes to the comment', () => {
  const list = ['Yes', 'No', 'Not applicable'];
  assert.deepEqual(fitToOptions('Yes, tested twice a year.', '', list), { answer: 'Yes', comment: 'Tested twice a year.', onList: true, fitted: true });
  assert.deepEqual(fitToOptions('yes', 'AES-256', list), { answer: 'Yes', comment: 'AES-256', onList: true, fitted: false });
  assert.deepEqual(fitToOptions('No - but planned', 'Next year', list), { answer: 'No', comment: 'But planned\nNext year', onList: true, fitted: true });
  assert.deepEqual(fitToOptions('We do not do this', '', list), { answer: 'No', comment: 'We do not do this', onList: true, fitted: true });
  assert.deepEqual(fitToOptions('N/A', '', list), { answer: 'Not applicable', comment: '', onList: true, fitted: true });
  assert.deepEqual(fitToOptions('Y', '', ['Y', 'N']).answer, 'Y');
  assert.equal(fitToOptions('Compliant with ISO', '', ['Compliant', 'Non-compliant']).answer, 'Compliant');
});
test('drop-down: an answer that fits no choice is left alone', () => {
  for (const a of ['4 hours', 'Yesterday we changed it', 'Nothing yet']) assert.deepEqual(fitToOptions(a, 'c', ['Yes', 'No']), { answer: a, comment: 'c', onList: false, fitted: false }, a);
  assert.equal(fitToOptions('Yes, mostly', '', ['Yes', 'Yes, mostly', 'No']).fitted, false);
  // Two choices mean "yes": it is not for the tool to choose between them.
  assert.equal(fitToOptions('We do this', '', ['Yes', 'Compliant']).onList, false);
});

test('drop-down: lists in the newer Excel format, behind a name or covering a whole column are read', () => {
  const cells = '<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Fully</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Partly</t></is></c></row></sheetData>';
  const rule = (at, formula) => `<dataValidation type="list" sqref="${at}"><formula1>${formula}</formula1></dataValidation>`;
  const newer = '<extLst><ext xmlns:x14="urn:x14" xmlns:xm="urn:xm"><x14:dataValidations><x14:dataValidation type="list"><x14:formula1><xm:f>\'Q &amp; A\'!$A$1:$A$2</xm:f></x14:formula1><xm:sqref>C2:C9 E4</xm:sqref></x14:dataValidation></x14:dataValidations></ext></extLst>';
  const names = '<definedNames><definedName name="Level">\'Q &amp; A\'!$A$1:$A$2</definedName><definedName name="Loop">Loop</definedName></definedNames>';
  const sheet = readXlsx(workbook(`${cells}<dataValidations>${rule('F2', 'level')}${rule('G2', '$A:$A')}${rule('H2', 'Loop')}${rule('I2', 'INDIRECT(B1)')}</dataValidations>${newer}`, { workbookPr: names })).sheets[0];
  for (const [r, c] of [[1, 2], [3, 4], [1, 5], [1, 6]]) assert.deepEqual(optionsAt(sheet, r, c), ['Fully', 'Partly'], `${r}:${c}`);
  assert.equal(optionsAt(sheet, 1, 7), null);
  assert.equal(optionsAt(sheet, 1, 8), null);
});

// ---------- two-part questions ----------
const both = [entry('Is customer data encrypted at rest?', 'Yes', { comment: 'AES-256.', date: '2026-09-15', source: { file: 'bank.xlsx', sheet: 'Data', row: 2 } }),
  entry('Is customer data encrypted in transit?', 'Yes, TLS 1.2 or higher.', { date: '2026-04-01', source: { file: 'health.csv', sheet: 'health', row: 3 } }),
  entry('Are background checks carried out on new employees before they start?', 'Yes')];
const ask = (q, lib = both, more = {}) => suggest(createMatcher(lib, DEFAULT_SYNONYMS), q, { ...options, ...more });
test('two-part: a question that names two scopes is split into one question for each', () => {
  assert.deepEqual(splitScope('Is customer data encrypted at rest and in transit?'), [{ term: 'at rest', question: 'is customer data encrypted at rest' }, { term: 'in transit', question: 'is customer data encrypted in transit' }]);
  assert.deepEqual(splitScope('Are both laptops and servers patched?').map((p) => p.question), ['are laptops patched', 'are servers patched']);
  assert.equal(splitScope('Is customer data encrypted at rest?'), null);
  assert.equal(splitScope('Do you use MFA?'), null);
});
test('two-part: a past answer for each part is offered together, but never as a ready draft', () => {
  const r = ask('Is customer data encrypted at rest and in transit?');
  assert.equal(r.status, 'check');
  assert.deepEqual(r.parts.map((p) => [p.term, p.entry.answer]), [['at rest', 'Yes'], ['in transit', 'Yes, TLS 1.2 or higher.']]);
  assert.ok(r.suggestions[0].traps.some((t) => t.kind === 'scope'));
});
test('two-part: nothing is offered unless every part has a clean past answer', () => {
  assert.equal(ask('Are background checks carried out on employees and contractors before they start?').parts, undefined);
  assert.equal(ask('Is customer data encrypted at rest and in transit?', both.slice(0, 1)).parts, undefined);
  const stale = [both[0], { ...both[1], answer: 'See above' }];
  assert.equal(ask('Is customer data encrypted at rest and in transit?', stale).parts, undefined);
  const watched = ask('Is customer data encrypted at rest and in transit?', both, { watch: ['AES'] });
  assert.equal(watched.parts, undefined);
  assert.equal(ask('Is customer data encrypted at rest?').parts, undefined);
});
test('two-part: the joined answer names each part and its sources', () => {
  const { parts } = ask('Is customer data encrypted at rest and in transit?');
  const plain = joinParts(parts);
  assert.equal(plain.answer, 'At rest: Yes AES-256.\nIn transit: Yes, TLS 1.2 or higher.');
  assert.equal(plain.comment, '');
  assert.equal(plain.basis.source, 'bank.xlsx, Data, row 2; health.csv, health, row 3');
  assert.equal(plain.basis.date, '2026-04-01');
  assert.match(plain.basis.warnings, /^Put together from 2 past answers/);
  const fitted = joinParts(parts, ['Yes', 'No'], true);
  assert.deepEqual([fitted.answer, fitted.comment], ['Yes', 'At rest: AES-256.\nIn transit: TLS 1.2 or higher.']);
  assert.equal(joinParts(parts, ['Yes', 'No'], false).answer, plain.answer);
  const mixed = [parts[0], { ...parts[1], entry: { ...parts[1].entry, answer: 'No' } }];
  assert.equal(joinParts(mixed, ['Yes', 'No'], true).answer, 'At rest: Yes AES-256.\nIn transit: No');
});

// ---------- protected session files ----------
const state = () => ({ past: [], fresh: null, decisions: new Map(), settings: { maxMonths: 6, watch: 'Quillmark', synonyms: 'a = b' } });
test('session: a passphrase encrypts the file, and the same passphrase opens it', async () => {
  const json = saveSession(state());
  const locked = await protectSession(json, 'correct horse battery', 2000);
  assert.ok(isProtected(locked) && !isProtected(json) && !isProtected('nonsense'));
  assert.ok(!locked.includes('Quillmark') && !locked.includes('maxMonths'));
  assert.deepEqual(Object.keys(JSON.parse(locked).encrypted), ['cipher', 'kdf', 'rounds', 'salt', 'iv', 'data']);
  assert.equal(await unlockSession(locked, 'correct horse battery'), json);
  assert.deepEqual(loadSession(await unlockSession(locked, 'correct horse battery'), openFile).settings, state().settings);
  assert.notEqual(await protectSession(json, 'correct horse battery', 2000), locked);
  assert.equal(JSON.parse(await protectSession(json, 'correct horse battery')).encrypted.rounds, 600000);
});
test('session: a wrong passphrase, a changed file and a short passphrase are refused', async () => {
  const locked = await protectSession(saveSession(state()), 'correct horse battery', 2000);
  await assert.rejects(unlockSession(locked, 'correct horse batterz'), /Wrong passphrase/);
  const raw = JSON.parse(locked);
  const flipped = { ...raw, encrypted: { ...raw.encrypted, data: (raw.encrypted.data[0] === 'A' ? 'B' : 'A') + raw.encrypted.data.slice(1) } };
  await assert.rejects(unlockSession(JSON.stringify(flipped), 'correct horse battery'), /Wrong passphrase/);
  await assert.rejects(unlockSession(JSON.stringify({ ...raw, encrypted: { ...raw.encrypted, rounds: 1 } }), 'correct horse battery'), /does not know/);
  await assert.rejects(unlockSession(JSON.stringify({ ...raw, encrypted: { ...raw.encrypted, cipher: 'none' } }), 'correct horse battery'), /does not know/);
  await assert.rejects(protectSession('{}', 'x'.repeat(MIN_PASSPHRASE - 1)), /at least 12 characters/);
  assert.throws(() => loadSession(locked, openFile), /protected with a passphrase/);
});

// ---------- Word tables ----------
const docx = (body) => zipSync({ 'word/document.xml': strToU8(`<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`) });
const tc = (text, extra = '') => `<w:tc><w:tcPr>${extra}</w:tcPr><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`;
test('Word: tables in a file made by another program are read as sheets', async () => {
  const f = openFile('brindlewick-review.docx', new Uint8Array(await readFile(new URL('./fixtures/brindlewick-review.docx', import.meta.url))));
  assert.equal(f.type, 'docx');
  assert.deepEqual(f.sheets.map((s) => [s.name, s.rows.length]), [['Table 1', 4], ['Table 2', 2]]);
  assert.deepEqual(f.sheets[0].rows[0], ['Ref', 'Question', 'Answer', 'Comment']);
  assert.deepEqual(f.sheets[0].rows[2], ['2', 'Is customer data encrypted at rest and in transit?', '', '']);
  assert.equal(f.sheets[1].rows[1][1], 'State your RTO.\nGive it in hours.');
  assert.deepEqual(guessColumns(f.sheets[0].rows, { needAnswer: false }), { headerRow: 0, question: 1, answer: 2, comment: 3, date: -1 });
});
test('Word: split runs, wide cells, nested tables, escaped and deleted text', () => {
  const body = `<w:p><w:r><w:t>Text outside a table is ignored</w:t></w:r></w:p><w:tbl><w:tr>${tc('Question')}${tc('Answer')}${tc('Date')}</w:tr>`
    + `<w:tr><w:tc><w:p><w:r><w:t xml:space="preserve">Is A &amp; B </w:t></w:r><w:r><w:t>on?</w:t></w:r><w:del><w:r><w:delText>gone</w:delText></w:r></w:del></w:p><w:p><w:r><w:t>Second</w:t><w:br/><w:t>line</w:t></w:r></w:p></w:tc>${tc('Yes', '<w:gridSpan w:val="2"/>')}</w:tr>`
    + `<w:tr>${tc('Outer?')}<w:tc><w:p/><w:tbl><w:tr>${tc('in')}${tc('side')}</w:tr></w:tbl><w:p/></w:tc>${tc('2026-01-01')}</w:tr></w:tbl>`;
  const [sheet] = readDocx(docx(body));
  assert.deepEqual(sheet.rows, [['Question', 'Answer', 'Date'], ['Is A & B on?\nSecond\nline', 'Yes', ''], ['Outer?', 'in | side', '2026-01-01']]);
  const e = readAnswers({ name: 'p.docx' }, sheet, guessColumns(sheet.rows)).entries;
  assert.deepEqual(e.map((x) => [x.answer, x.date]), [['Yes', null], ['in | side', '2026-01-01']]);
});
test('Word: files without a table, damaged files and old .doc files say why', () => {
  assert.throws(() => openFile('a.docx', docx('<w:p><w:r><w:t>Hello</w:t></w:r></w:p>')), /No tables were found/);
  assert.throws(() => openFile('a.docx', zipSync({ 'x.txt': strToU8('x') })), /No document was found/);
  assert.throws(() => openFile('a.docx', strToU8('hello')), /does not look like an \.docx file/);
  assert.throws(() => openFile('a.docx', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])), /password protected or in an old format/);
  assert.throws(() => openFile('a.doc', strToU8('x')), /Only \.xlsx, \.docx/);
});
