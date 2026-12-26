import { readFile } from 'node:fs/promises';
import { strToU8, zipSync, unzipSync, strFromU8 } from 'fflate';
import { openFile, guessColumns, readAnswers, readQuestions } from '../src/core/table.js';

export const sample = async (name) => openFile(name, new Uint8Array(await readFile(new URL(`../samples/${name}`, import.meta.url))));
export const csvFile = (name, text) => openFile(name, strToU8(text));
export const parts = (bytes) => Object.fromEntries(Object.entries(unzipSync(bytes)).map(([k, v]) => [k, strFromU8(v)]));
export const entry = (question, answer, more = {}) => ({ question, answer, comment: '', date: '2026-10-01', unclearDate: false, source: { file: 'a.csv', sheet: 'a', row: 2 }, ...more });
export const answersOf = (file) => file.sheets.flatMap((s) => { const m = guessColumns(s.rows); return m.question < 0 ? [] : readAnswers(file, s, m).entries; });
export const questionsOf = (file, i = 0) => { const m = guessColumns(file.sheets[i].rows, { needAnswer: false }); return { map: m, ...readQuestions(file.sheets[i], i, m) }; };

/** A small workbook written by hand, so odd but legal XML can be tested. */
export function workbook(sheetXml, { styles, shared, workbookPr = '' } = {}) {
  const ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const files = {
    '[Content_Types].xml': `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>`,
    '_rels/.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook ${ns} xmlns:r="${rel}">${workbookPr}<sheets><sheet name="Q &amp; A" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/>${styles ? `<Relationship Id="rId2" Type="${rel}/styles" Target="styles.xml"/>` : ''}${shared ? `<Relationship Id="rId3" Type="${rel}/sharedStrings" Target="sharedStrings.xml"/>` : ''}</Relationships>`,
    'xl/worksheets/sheet1.xml': sheetXml.includes('<worksheet') || sheetXml.includes(':worksheet') ? sheetXml : `<worksheet ${ns}>${sheetXml}</worksheet>`,
  };
  if (styles) files['xl/styles.xml'] = `<styleSheet ${ns}>${styles}</styleSheet>`;
  if (shared) files['xl/sharedStrings.xml'] = `<sst ${ns}>${shared}</sst>`;
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
}
