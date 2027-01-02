// Writes two exported workbooks and a Word file to the folder given, for check_export.py to open with other programs.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { sample, questionsOf } from './helpers.mjs';
import { exportQuestionnaire } from '../src/core/export.js';
import { openFile } from '../src/core/table.js';

const dir = process.argv[2]; await mkdir(dir, { recursive: true });
const f = await sample('new-tessaby-freight-review.xlsx');
const sheets = [1, 2].map((i) => questionsOf(f, i));
const questions = sheets.flatMap((s) => s.questions);
const decisions = new Map(questions.map((q, i) => [q.id, { state: 'accepted', answer: i ? `Answer ${i}` : '=1+1', comment: i % 2 ? 'Line one\nline <two> & é' : '', basis: null }]));
for (const internal of [false, true]) {
  const out = exportQuestionnaire(f, [null, sheets[0].map, sheets[1].map], questions, decisions, new Map(), { internal });
  if (out.skipped.length) throw new Error('cells were skipped');
  await writeFile(join(dir, internal ? 'review.xlsx' : 'send.xlsx'), out.bytes);
}

const word = openFile('brindlewick-review.docx', new Uint8Array(await readFile(new URL('./fixtures/brindlewick-review.docx', import.meta.url))));
const tables = word.sheets.map((_, i) => questionsOf(word, i));
const asked = tables.flatMap((t) => t.questions);
const filled = exportQuestionnaire(word, tables.map((t) => t.map), asked, new Map(asked.map((q, i) => [q.id, { state: 'accepted', answer: `Answer ${i}`, comment: 'Line one\nline <two> & é', basis: null }])), new Map());
if (filled.skipped.length) throw new Error('Word cells were skipped');
await writeFile(join(dir, 'word.docx'), filled.bytes);
